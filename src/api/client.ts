import type {
  ApiEnvelope,
  Appointment,
  OtpChannel,
  OtpRequestResult,
  OtpVerifyResult,
  PatientCandidate,
  Profile,
  RuntimeConfig,
  TokenPair,
  VisitResult,
  StudyItem,
  LabPanel,
  HistoryList,
  CalendarDay,
  CalendarDateDetail,
} from './types';
import { clearAccessToken, getAccessToken, setAccessToken } from '../session/tokenStore';
import {
  ACCESS_REFRESH_SKEW_MS,
  clearLoginPendingFlag,
  clearLogoutFlag,
  combineSignals,
  getAbortSignal,
  getGeneration,
  getLoginPendingAttemptId,
  getServerSession,
  hasLoginPendingFlag,
  hasLogoutFlag,
  isCurrentGeneration,
  isSessionChangedError,
  isStaleSessionError,
  newLoginAttemptId,
  nowMs,
  PREEMPT_REFRESH_MIN_TTL_SEC,
  REFRESH_RACE_RETRY_MS,
  SessionChangedError,
  setLoginPendingFlag,
  setLogoutFlag,
  setServerSession,
  StaleSessionError,
  trackLogoutNetwork,
  waitForLogoutSettled,
} from '../session/sessionGate';
import { CACHE_TTL, cachedRead, clearResourceCache, setCachePatient } from './resourceCache';

export { clearResourceCache, setCachePatient };

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: string, status: number, retryable: boolean) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

type RefreshFn = () => Promise<boolean>;

let refreshFn: RefreshFn | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let refreshSessionInFlight: Promise<TokenPair> | null = null;
let onSessionLost: (() => void) | null = null;
let onSessionChanged: (() => void) | null = null;
let displayUntilMs = 0;
let displayExpiryTimer = 0;
let preemptRefreshTimer = 0;
let onDisplayExpired: (() => void) | null = null;
let onPreemptRefresh: (() => void) | null = null;
/** Aborts in-flight OTP verify / select-patient so a late Set-Cookie cannot land. */
let loginAuthAbort: AbortController | null = null;
/** Aborts discard-logout clearing an orphaned cookie once a newer login is accepted. */
let discardCookieAbort: AbortController | null = null;
/** Bumped when a login cookie/session is accepted; discard logout is tied to the prior epoch. */
let authCookieEpoch = 0;
/** Serializes cookie-setting select-patient completions. */
let loginCompletionTail: Promise<void> = Promise.resolve();

/** Cancel in-flight verify/select so a superseded attempt cannot set lk_refresh. */
export function abortInflightLoginAuth(): void {
  loginAuthAbort?.abort();
  loginAuthAbort = null;
}

/**
 * Abort any in-flight verify/select and clear a cookie that may already have been
 * applied from Set-Cookie while the aborted response body was still being read.
 * Also resumes clear when an incomplete select left login-pending without a live request
 * (does not restart clear for a plain user-logout flag alone).
 */
export function cancelLoginAttempt(): void {
  const inflight = loginAuthAbort;
  if (inflight) {
    const wasLive = !inflight.signal.aborted;
    inflight.abort();
    loginAuthAbort = null;
    if (wasLive) {
      discardStaleVerifyCookie();
      return;
    }
  }
  if (hasLoginPendingFlag()) discardStaleVerifyCookie();
}

function takeLoginAuthSignal(): AbortSignal {
  cancelLoginAttempt();
  const ac = new AbortController();
  loginAuthAbort = ac;
  return ac.signal;
}

function releaseLoginAuthSignal(signal: AbortSignal): void {
  if (loginAuthAbort && loginAuthAbort.signal === signal) {
    loginAuthAbort = null;
  }
}

/** Await tracked stale-cookie logout (OTP completion waits on the same gate). */
export function awaitStaleCookieClear(): Promise<void> {
  return waitForLogoutSettled();
}

/** Web login completion requires access + positive TTL + opaque session id. */
export function isCompleteLoginSession(data: unknown): data is TokenPair {
  if (!data || typeof data !== 'object') return false;
  const d = data as TokenPair;
  return (
    typeof d.access === 'string' &&
    d.access.length > 0 &&
    typeof d.access_expires_in === 'number' &&
    Number.isFinite(d.access_expires_in) &&
    d.access_expires_in > 0 &&
    typeof d.session === 'string' &&
    d.session.length > 0
  );
}

/**
 * Bind incomplete-login flags to a cross-tab unique attempt id (localStorage).
 * Throws when the shared mark cannot be persisted — caller must not send selectPatient.
 */
function markLoginPendingAttempt(): string {
  authCookieEpoch += 1;
  const attemptId = newLoginAttemptId();
  if (!setLoginPendingFlag(attemptId)) {
    throw new ApiError('INTERNAL', 500, true);
  }
  setLogoutFlag();
  return attemptId;
}

/**
 * Accept tokens from the current login attempt: validate required fields first,
 * then bump cookie epoch (aborting any in-flight stale-cookie logout) and apply.
 * Incomplete payloads leave pending/logout flags untouched.
 */
export function acceptLoginSession(data: TokenPair): void {
  if (!isCompleteLoginSession(data)) {
    throw new ApiError('INTERNAL', 500, false);
  }
  const pendingAttempt = getLoginPendingAttemptId();
  authCookieEpoch += 1;
  discardCookieAbort?.abort();
  discardCookieAbort = null;
  if (pendingAttempt != null) clearLoginPendingFlag(pendingAttempt);
  clearLogoutFlag();
  applyTokens(data);
}

/**
 * Late verify/select may have set HttpOnly lk_refresh while the UI already moved on.
 * Clear that cookie only when no newer session is open; track logout so OTP waits,
 * and abort the clear if a newer login is accepted before the response arrives.
 * Flags clear only after confirmed logout HTTP 2xx for the attempt id captured up front.
 */
export function discardStaleVerifyCookie(): void {
  if (getAccessToken() || getServerSession()) return;
  const epoch = authCookieEpoch;
  // Capture before the network call; null means we must not clear a later attempt's mark.
  const pendingAttempt = getLoginPendingAttemptId();
  setLogoutFlag();
  const ac = new AbortController();
  discardCookieAbort?.abort();
  discardCookieAbort = ac;
  void trackLogoutNetwork(async () => {
    try {
      await logoutSession(null, ac.signal);
      if (epoch !== authCookieEpoch) return;
      if (pendingAttempt == null) return;
      clearLoginPendingFlag(pendingAttempt);
      clearLogoutFlag();
    } catch {
      // Keep flags on network/5xx/abort — only confirmed 2xx clears incomplete login.
    } finally {
      if (discardCookieAbort === ac) discardCookieAbort = null;
    }
  });
}

export function configureSessionHooks(hooks: {
  refresh: RefreshFn;
  onSessionLost: () => void;
  onSessionChanged?: () => void;
  onDisplayExpired?: () => void;
  onPreemptRefresh?: () => void;
}): void {
  refreshFn = hooks.refresh;
  onSessionLost = hooks.onSessionLost;
  onSessionChanged = hooks.onSessionChanged ?? null;
  onDisplayExpired = hooks.onDisplayExpired ?? null;
  onPreemptRefresh = hooks.onPreemptRefresh ?? null;
}

export function resetSharedRefresh(): void {
  refreshInFlight = null;
  refreshSessionInFlight = null;
  clearResourceCache();
}

/** Test helper: drop in-flight login completion/abort bookkeeping between cases. */
export function resetLoginAuthForTests(): void {
  loginAuthAbort?.abort();
  loginAuthAbort = null;
  discardCookieAbort?.abort();
  discardCookieAbort = null;
  loginCompletionTail = Promise.resolve();
  authCookieEpoch = 0;
}

export function getDisplayUntilMs(): number {
  return displayUntilMs;
}

/** Patient data may render only while the local display clock has not elapsed. */
export function canDisplayPatientData(): boolean {
  return displayUntilMs > 0 && nowMs() < displayUntilMs;
}

export function isDisplayExpired(): boolean {
  return displayUntilMs > 0 && nowMs() >= displayUntilMs;
}

export function clearAccessSchedule(): void {
  displayUntilMs = 0;
  if (displayExpiryTimer) {
    window.clearTimeout(displayExpiryTimer);
    displayExpiryTimer = 0;
  }
  if (preemptRefreshTimer) {
    window.clearTimeout(preemptRefreshTimer);
    preemptRefreshTimer = 0;
  }
}

function scheduleDisplayTimers(expiresInSec: number): void {
  clearAccessSchedule();
  const issued = nowMs();
  const ttlMs = Math.max(0, expiresInSec) * 1000;
  displayUntilMs = issued + ttlMs;

  displayExpiryTimer = window.setTimeout(() => {
    onDisplayExpired?.();
  }, ttlMs);

  // Preemptive refresh 30s before displayUntil only when TTL > 60s.
  if (expiresInSec > PREEMPT_REFRESH_MIN_TTL_SEC) {
    const delay = Math.max(0, ttlMs - ACCESS_REFRESH_SKEW_MS);
    preemptRefreshTimer = window.setTimeout(() => {
      onPreemptRefresh?.();
    }, delay);
  }
}

async function sharedRefresh(): Promise<boolean> {
  if (!refreshFn) return false;
  if (!refreshInFlight) {
    const gen = getGeneration();
    refreshInFlight = (async () => {
      try {
        const ok = await refreshFn();
        if (!isCurrentGeneration(gen)) return false;
        return ok;
      } catch (e) {
        if (isStaleSessionError(e) || isSessionChangedError(e)) return false;
        return false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export function __testSharedRefreshState(): { inFlight: boolean } {
  return { inFlight: refreshInFlight !== null || refreshSessionInFlight !== null };
}

async function parseEnvelope<T>(res: Response): Promise<ApiEnvelope<T>> {
  let text: string;
  try {
    text = await res.text();
  } catch {
    // Headers (and Set-Cookie) may already be applied; surface as retryable network failure.
    throw new ApiError('NETWORK', 0, true);
  }
  if (!text) return { success: res.ok };
  try {
    return JSON.parse(text) as ApiEnvelope<T>;
  } catch {
    return { success: false, error_details: { code: 'INTERNAL', message: 'bad json' } };
  }
}

function raise(env: ApiEnvelope<unknown>, status: number): never {
  const code = env.error_details?.code || (status >= 500 ? 'INTERNAL' : 'INTERNAL');
  const retryable = status === 0 || status >= 500 || code === 'INTERNAL';
  throw new ApiError(code, status, retryable);
}

function loseSession(): never {
  clearAccessToken();
  setServerSession(null);
  clearAccessSchedule();
  onSessionLost?.();
  throw new ApiError('UNAUTHORIZED', 401, false);
}

function sessionChanged(): never {
  clearAccessToken();
  setServerSession(null);
  clearAccessSchedule();
  onSessionChanged?.();
  throw new SessionChangedError();
}

type RequestOpts = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  retryOn401?: boolean;
  signal?: AbortSignal;
  afterLogout?: boolean;
  ignoreSessionAbort?: boolean;
};

async function request<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  if (opts.afterLogout) {
    await waitForLogoutSettled();
  }

  const gen = getGeneration();
  const signal = opts.ignoreSessionAbort
    ? opts.signal
    : combineSignals(getAbortSignal(), opts.signal);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (path.startsWith('/api/auth/')) {
    headers['X-LK-Client'] = 'web';
  }
  if (opts.auth) {
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      signal,
      keepalive: opts.ignoreSessionAbort === true,
    });
  } catch (e) {
    if (!isCurrentGeneration(gen) || (e instanceof DOMException && e.name === 'AbortError')) {
      resetSharedRefresh();
      throw new StaleSessionError();
    }
    throw new ApiError('NETWORK', 0, true);
  }

  if (!opts.ignoreSessionAbort && !isCurrentGeneration(gen)) {
    resetSharedRefresh();
    throw new StaleSessionError();
  }

  if (res.status === 401 && opts.auth) {
    if (opts.retryOn401 !== false) {
      const ok = await sharedRefresh();
      if (!isCurrentGeneration(gen)) {
        resetSharedRefresh();
        throw new StaleSessionError();
      }
      if (ok) {
        return request<T>(path, { ...opts, retryOn401: false });
      }
      loseSession();
    }
    loseSession();
  }

  if (res.status === 204) {
    if (!opts.ignoreSessionAbort && !isCurrentGeneration(gen)) throw new StaleSessionError();
    return undefined as T;
  }

  const env = await parseEnvelope<T>(res);
  if (!opts.ignoreSessionAbort && !isCurrentGeneration(gen)) {
    resetSharedRefresh();
    throw new StaleSessionError();
  }

  if (res.status === 409) {
    const code = env.error_details?.code || '';
    if (code === 'SESSION_CHANGED') sessionChanged();
    if (code === 'REFRESH_RACE') {
      throw new ApiError('REFRESH_RACE', 409, true);
    }
  }

  if (!res.ok || env.success === false) {
    raise(env, res.status);
  }
  return env.data as T;
}

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch('/runtime-config.json', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return { clinic_phone: import.meta.env.VITE_CLINIC_PHONE ?? '', seasonal_ny: false };
    const data = (await res.json()) as RuntimeConfig;
    return {
      clinic_phone: data.clinic_phone || import.meta.env.VITE_CLINIC_PHONE || '',
      seasonal_ny: Boolean(data.seasonal_ny),
    };
  } catch {
    // fall through
  }
  return { clinic_phone: import.meta.env.VITE_CLINIC_PHONE ?? '', seasonal_ny: false };
}

function asHistoryList<T>(raw: T[] | HistoryList<T> | undefined): HistoryList<T> {
  if (Array.isArray(raw)) return { items: raw, available_years: [] };
  return { items: raw?.items ?? [], available_years: raw?.available_years ?? [] };
}

export function requestOtp(phone: string, channel: OtpChannel = 'email'): Promise<OtpRequestResult> {
  return request('/api/auth/otp/request', { body: { phone, channel }, afterLogout: true });
}

export async function verifyOtp(requestId: string, code: string): Promise<OtpVerifyResult> {
  const signal = takeLoginAuthSignal();
  try {
    return await request('/api/auth/otp/verify', {
      body: { request_id: requestId, code },
      afterLogout: true,
      signal,
    });
  } finally {
    releaseLoginAuthSignal(signal);
  }
}

/**
 * Cookie-setting login completion. Serialized so a superseded select cannot race a newer one;
 * shares the login AbortController so a newer attempt aborts an in-flight select.
 * Sets the durable logout flag after aborting prior attempts and before the request so a
 * Set-Cookie that lands without an accepted body cannot survive phone-change clear or reload
 * (cleared only by acceptLoginSession or a confirmed cookie-clear logout).
 */
export async function selectPatient(selectToken: string, patientId: number): Promise<TokenPair> {
  // Abort prior verify/select (may start a clear for the old epoch).
  cancelLoginAttempt();
  // Persist shared pending before any cookie-setting request; abort if storage write fails.
  markLoginPendingAttempt();
  const ac = new AbortController();
  loginAuthAbort = ac;
  const signal = ac.signal;
  const run = loginCompletionTail.then(async () => {
    if (signal.aborted) throw new StaleSessionError();
    await waitForLogoutSettled();
    if (signal.aborted) throw new StaleSessionError();
    if (!hasLoginPendingFlag()) {
      // Mark must still be present before Set-Cookie can be requested.
      throw new ApiError('INTERNAL', 500, true);
    }
    return request<TokenPair>('/api/auth/otp/select-patient', {
      body: { select_token: selectToken, patient_id: patientId },
      afterLogout: true,
      signal,
    });
  });
  loginCompletionTail = run.then(
    () => undefined,
    () => undefined,
  );
  try {
    return await run;
  } catch (e) {
    // Storage failure before the request: do not start cookie discard.
    if (e instanceof ApiError && e.code === 'INTERNAL' && !hasLoginPendingFlag()) {
      throw e;
    }
    // Body read/parse (or other) failure after headers may already have applied Set-Cookie.
    discardStaleVerifyCookie();
    throw e;
  } finally {
    releaseLoginAuthSignal(signal);
  }
}

export function applyTokens(data: TokenPair): void {
  setAccessToken(data.access);
  if (data.session) setServerSession(data.session);
  if (typeof data.access_expires_in === 'number') {
    scheduleDisplayTimers(data.access_expires_in);
  }
}

async function refreshOnce(gen: number): Promise<TokenPair> {
  const session = getServerSession();
  const body: Record<string, string> = {};
  if (session) body.session = session;
  const data = await request<TokenPair>('/api/auth/refresh', {
    method: 'POST',
    body,
    retryOn401: false,
  });
  if (!isCurrentGeneration(gen)) {
    resetSharedRefresh();
    throw new StaleSessionError();
  }
  applyTokens(data);
  return data;
}

async function refreshSessionInner(): Promise<TokenPair> {
  const gen = getGeneration();
  try {
    return await refreshOnce(gen);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'REFRESH_RACE') {
      await new Promise((r) => setTimeout(r, REFRESH_RACE_RETRY_MS));
      if (!isCurrentGeneration(gen)) throw new StaleSessionError();
      try {
        return await refreshOnce(gen);
      } catch (e2) {
        if (e2 instanceof ApiError && e2.code === 'REFRESH_RACE') {
          loseSession();
        }
        throw e2;
      }
    }
    throw e;
  }
}

/** At most one refresh in flight across preempt / displayUntil / 401 retry. */
export async function refreshSession(): Promise<TokenPair> {
  if (!refreshSessionInFlight) {
    refreshSessionInFlight = refreshSessionInner().finally(() => {
      refreshSessionInFlight = null;
    });
  }
  return refreshSessionInFlight;
}

/**
 * Ю1/Ю2: show «checking», then one refresh; only mutate UI if generation is still current.
 */
export async function revalidateDisplay(hooks: {
  onChecking: () => void;
  onOk: () => void;
  onFail: () => void;
}): Promise<void> {
  const gen = getGeneration();
  hooks.onChecking();
  try {
    await refreshSession();
    if (!isCurrentGeneration(gen)) return;
    hooks.onOk();
  } catch {
    if (!isCurrentGeneration(gen)) return;
    hooks.onFail();
  }
}

/**
 * Logout with keepalive outside the shared AbortController.
 * Pass session explicitly so it survives local clear (Ш4).
 * Omit session for post-F5 logout-flag recovery (Ш2).
 * extraSignal aborts an in-flight stale-cookie clear when a newer login wins.
 */
export function logoutSession(session?: string | null, extraSignal?: AbortSignal): Promise<void> {
  const body: Record<string, string> = {};
  const sid = session === undefined ? getServerSession() : session;
  if (sid) body.session = sid;
  const ac = new AbortController();
  const timer = window.setTimeout(() => ac.abort(), 5_000);
  const signal = extraSignal ? combineSignals(ac.signal, extraSignal) : ac.signal;
  return request<void>('/api/auth/logout', {
    method: 'POST',
    body,
    retryOn401: false,
    signal,
    ignoreSessionAbort: true,
  }).finally(() => window.clearTimeout(timer));
}

/**
 * Run logout and clear incomplete-login / logout flags only after HTTP 2xx.
 * Keep flags on network failure, client abort (Э1), and non-2xx (e.g. 502/503).
 * Pending mark is cleared only for the attempt id captured before the request.
 */
export async function logoutClearingFlag(session?: string | null): Promise<'ok' | 'keep'> {
  const pendingAttempt = getLoginPendingAttemptId();
  try {
    await logoutSession(session);
    if (pendingAttempt != null) clearLoginPendingFlag(pendingAttempt);
    clearLogoutFlag();
    return 'ok';
  } catch {
    return 'keep';
  }
}

/** Logout after F5 with the logout flag: no session in body; clear flag unless keep. */
export async function logoutAfterFlag(): Promise<'ok' | 'network'> {
  const result = await logoutClearingFlag(null);
  return result === 'keep' ? 'network' : 'ok';
}

export function getProfile(): Promise<Profile> {
  return cachedRead('profile', '', CACHE_TTL.profile, () => request('/api/me/profile', { auth: true }));
}

export function getAppointments(status: 'upcoming' | 'past'): Promise<Appointment[]> {
  return request(`/api/me/appointments?status=${status}`, { auth: true });
}

export async function getVisits(opts?: { year?: number | 'all'; from?: string; to?: string }): Promise<HistoryList<Appointment>> {
  const q = new URLSearchParams();
  if (opts?.year && opts.year !== 'all') q.set('year', String(opts.year));
  if (opts?.from) q.set('from', opts.from);
  if (opts?.to) q.set('to', opts.to);
  const suffix = q.toString() ? `?${q.toString()}` : '';
  const raw = await cachedRead('history', suffix, CACHE_TTL.history, () =>
    request<Appointment[] | HistoryList<Appointment>>(`/api/me/visits${suffix}`, { auth: true }),
  );
  return asHistoryList(raw);
}

export function getVisitResult(planningId: number): Promise<VisitResult> {
  return request(`/api/me/visits/${planningId}/result`, { auth: true });
}

export function getChartResult(motconsuId: number): Promise<VisitResult> {
  return request(`/api/me/charts/${motconsuId}/result`, { auth: true });
}

export function getLinkedCards(): Promise<PatientCandidate[]> {
  return cachedRead('cards', '', CACHE_TTL.profile, () => request('/api/auth/cards', { auth: true }));
}

export function switchCard(patientId: number): Promise<TokenPair> {
  return request('/api/auth/switch-card', {
    auth: true,
    body: { patient_id: patientId },
  });
}

export async function getStudies(year?: number | 'all'): Promise<HistoryList<StudyItem>> {
  const suffix = year && year !== 'all' ? `?year=${year}` : '';
  const raw = await cachedRead('studies', suffix, CACHE_TTL.studies, () =>
    request<StudyItem[] | HistoryList<StudyItem>>(`/api/me/studies${suffix}`, { auth: true }),
  );
  return asHistoryList(raw);
}

export async function getLabPanels(year?: number | 'all'): Promise<HistoryList<LabPanel>> {
  const q = new URLSearchParams({ days_back: '0' });
  if (year && year !== 'all') q.set('year', String(year));
  const raw = await cachedRead('labs', q.toString(), CACHE_TTL.labs, () =>
    request<LabPanel[] | HistoryList<LabPanel>>(`/api/me/lab-panels?${q.toString()}`, { auth: true }),
  );
  return asHistoryList(raw);
}

export function getCalendarMonth(month: string): Promise<CalendarDay[]> {
  return cachedRead('calendar-month', month, CACHE_TTL.month, () =>
    request(`/api/calendar?month=${encodeURIComponent(month)}`, { auth: true }),
  );
}

export function getCalendarDate(date: string): Promise<CalendarDateDetail> {
  return cachedRead('calendar-day', date, CACHE_TTL.day, () =>
    request(`/api/calendar?date=${encodeURIComponent(date)}`, { auth: true }),
  );
}

type BinaryOpts = {
  signal?: AbortSignal;
  retryOn401?: boolean;
};

/** Authorized binary GET sharing session abort, generation and 401 refresh with JSON requests. */
async function requestBinary(path: string, opts: BinaryOpts = {}): Promise<Blob> {
  const gen = getGeneration();
  const signal = combineSignals(getAbortSignal(), opts.signal);
  const headers: Record<string, string> = { Accept: 'application/pdf' };
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
      signal,
    });
  } catch (e) {
    if (!isCurrentGeneration(gen) || (e instanceof DOMException && e.name === 'AbortError')) {
      resetSharedRefresh();
      throw new StaleSessionError();
    }
    throw new ApiError('NETWORK', 0, true);
  }

  if (!isCurrentGeneration(gen)) {
    resetSharedRefresh();
    throw new StaleSessionError();
  }

  if (res.status === 401) {
    if (opts.retryOn401 !== false) {
      const ok = await sharedRefresh();
      if (!isCurrentGeneration(gen)) {
        resetSharedRefresh();
        throw new StaleSessionError();
      }
      if (ok) return requestBinary(path, { ...opts, retryOn401: false });
      loseSession();
    }
    loseSession();
  }

  if (!res.ok) {
    if (res.status === 404) throw new ApiError('NOT_FOUND', 404, false);
    if (res.status === 503) throw new ApiError('STUDY_UNAVAILABLE', 503, true);
    throw new ApiError('INTERNAL', res.status, false);
  }
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (!type.includes('application/pdf')) {
    throw new ApiError('INTERNAL', res.status, false);
  }
  const blob = await res.blob();
  if (!isCurrentGeneration(gen)) {
    resetSharedRefresh();
    throw new StaleSessionError();
  }
  return blob;
}

/** Authorized PDF bytes. The URL is a fixed API path, never a client-supplied file location. */
export function fetchStudyPdf(studyId: number, opts: { signal?: AbortSignal } = {}): Promise<Blob> {
  if (!Number.isInteger(studyId) || studyId <= 0) {
    return Promise.reject(new ApiError('VALIDATION', 400, false));
  }
  return requestBinary(`/api/me/studies/${studyId}/file`, opts);
}

export async function quietBootstrap(): Promise<boolean> {
  // Shared incomplete-login mark (localStorage) must block cookie refresh before any /refresh.
  if (hasLogoutFlag() || hasLoginPendingFlag()) return false;
  try {
    await refreshSession();
    return true;
  } catch (e) {
    if (isStaleSessionError(e) || isSessionChangedError(e)) return false;
    clearAccessToken();
    setServerSession(null);
    clearAccessSchedule();
    return false;
  }
}
