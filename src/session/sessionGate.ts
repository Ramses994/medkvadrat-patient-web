/** In-memory session generation + opaque server session id for this tab. */

export const CABINET_LOCK = 'lk-cabinet';
export const LOGOUT_FLAG = 'lk_logout';
/** Durable mark that select-patient may have set a cookie without an accepted session. */
export const LOGIN_PENDING_FLAG = 'lk_login_pending';
export const LOGOUT_TIMEOUT_MS = 5_000;
export const REFRESH_RACE_RETRY_MS = 300;
export const ACCESS_REFRESH_SKEW_MS = 30_000;
/** Preemptive refresh only when access TTL is longer than this (seconds). */
export const PREEMPT_REFRESH_MIN_TTL_SEC = 60;

export class StaleSessionError extends Error {
  constructor() {
    super('stale-session');
    this.name = 'StaleSessionError';
  }
}

export function isStaleSessionError(e: unknown): e is StaleSessionError {
  return e instanceof StaleSessionError;
}

export class SessionChangedError extends Error {
  constructor() {
    super('session-changed');
    this.name = 'SessionChangedError';
  }
}

export function isSessionChangedError(e: unknown): e is SessionChangedError {
  return e instanceof SessionChangedError;
}

let generation = 0;
let controller = new AbortController();
let logoutWait: Promise<void> | null = null;
let serverSession: string | null = null;
/** Controllable clock for access-expiry timers (tests may replace). */
export let nowMs = () => Date.now();
export function setNowMs(fn: () => number): void {
  nowMs = fn;
}

export function getGeneration(): number {
  return generation;
}

export function getAbortSignal(): AbortSignal {
  return controller.signal;
}

export function getServerSession(): string | null {
  return serverSession;
}

export function setServerSession(session: string | null): void {
  serverSession = session;
}

/** Abort in-flight work (except keepalive logout) and advance the generation. */
export function advanceSession(): number {
  generation += 1;
  controller.abort();
  controller = new AbortController();
  return generation;
}

export function isCurrentGeneration(gen: number): boolean {
  return gen === generation;
}

export function waitForLogoutSettled(): Promise<void> {
  return logoutWait ?? Promise.resolve();
}

/** Test helper: drop a tracked logout wait left by an aborted clear. */
export function resetLogoutWaitForTests(): void {
  logoutWait = null;
}

/** Run logout network work; waiters (OTP) unblock after settle or timeout. */
export function trackLogoutNetwork(work: () => Promise<void>): Promise<void> {
  const timed = Promise.race([
    work().catch(() => undefined),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, LOGOUT_TIMEOUT_MS);
    }),
  ]);
  const tracked = timed.finally(() => {
    if (logoutWait === tracked) logoutWait = null;
  });
  logoutWait = tracked;
  return tracked;
}

export function combineSignals(primary: AbortSignal, extra?: AbortSignal): AbortSignal {
  if (!extra) return primary;
  if (typeof AbortSignal !== 'undefined' && 'any' in AbortSignal && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([primary, extra]);
  }
  const out = new AbortController();
  const abort = () => out.abort();
  if (primary.aborted || extra.aborted) {
    out.abort();
    return out.signal;
  }
  primary.addEventListener('abort', abort, { once: true });
  extra.addEventListener('abort', abort, { once: true });
  return out.signal;
}

export function setLogoutFlag(): void {
  try {
    sessionStorage.setItem(LOGOUT_FLAG, '1');
  } catch {
    // ignore
  }
}

export function hasLogoutFlag(): boolean {
  try {
    return sessionStorage.getItem(LOGOUT_FLAG) === '1';
  } catch {
    return false;
  }
}

export function clearLogoutFlag(): void {
  try {
    sessionStorage.removeItem(LOGOUT_FLAG);
  } catch {
    // ignore
  }
}

/** Cross-tab unique attempt id (not a per-tab counter starting at 0). */
export function newLoginAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Cross-tab incomplete-login mark (localStorage): value is the attempt id.
 * Shared across tabs of the same origin so an orphan Set-Cookie cannot restore via refresh.
 * Returns false when the write did not stick (quota / disabled storage).
 */
export function setLoginPendingFlag(attemptId: string): boolean {
  if (!attemptId) return false;
  try {
    // Drop legacy per-tab mark if present.
    sessionStorage.removeItem(LOGIN_PENDING_FLAG);
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(LOGIN_PENDING_FLAG, attemptId);
    return localStorage.getItem(LOGIN_PENDING_FLAG) === attemptId;
  } catch {
    return false;
  }
}

export function getLoginPendingAttemptId(): string | null {
  try {
    const v = localStorage.getItem(LOGIN_PENDING_FLAG);
    if (v != null && v !== '') return v;
  } catch {
    // ignore
  }
  try {
    // Migrate legacy sessionStorage mark once.
    if (sessionStorage.getItem(LOGIN_PENDING_FLAG) === '1') {
      const id = 'legacy';
      if (setLoginPendingFlag(id)) {
        sessionStorage.removeItem(LOGIN_PENDING_FLAG);
        return id;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function hasLoginPendingFlag(): boolean {
  return getLoginPendingAttemptId() != null;
}

/**
 * Clear shared pending only when the stored id still matches attemptId.
 * Never clears unconditionally — callers must pass the id captured before the network call.
 */
export function clearLoginPendingFlag(attemptId: string): void {
  if (!attemptId) return;
  try {
    sessionStorage.removeItem(LOGIN_PENDING_FLAG);
  } catch {
    // ignore
  }
  try {
    const cur = localStorage.getItem(LOGIN_PENDING_FLAG);
    if (cur !== attemptId) return;
    localStorage.removeItem(LOGIN_PENDING_FLAG);
  } catch {
    // ignore
  }
}

/** Test helper: drop shared pending regardless of attempt id. */
export function resetLoginPendingForTests(): void {
  try {
    sessionStorage.removeItem(LOGIN_PENDING_FLAG);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(LOGIN_PENDING_FLAG);
  } catch {
    // ignore
  }
}

/** True when the page is a secure context (https / localhost). */
export function isSecurePageContext(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext === true;
}

export function locksSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.locks?.request;
}

type LockHandle = { release: () => void };

/**
 * Hold the exclusive cabinet lock for this tab's lifetime.
 * Uses a normal (queued) locks.request — if another tab holds it, onWaiting fires
 * until that tab closes and this one acquires the lock.
 */
export async function holdCabinetLock(onWaiting: () => void): Promise<LockHandle> {
  const locks = navigator.locks;
  if (!locks?.request) {
    return { release: () => undefined };
  }

  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });

  let acquired!: () => void;
  const ready = new Promise<void>((r) => {
    acquired = r;
  });

  void locks.request(CABINET_LOCK, async () => {
    acquired();
    await held;
  });

  const waitingTimer = window.setTimeout(() => {
    onWaiting();
  }, 0);

  await ready;
  window.clearTimeout(waitingTimer);
  return { release };
}
