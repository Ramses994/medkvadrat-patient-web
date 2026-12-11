import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptLoginSession,
  cancelLoginAttempt,
  discardStaleVerifyCookie,
  logoutClearingFlag,
  resetLoginAuthForTests,
  resetSharedRefresh,
  selectPatient,
} from './client';
import {
  advanceSession,
  clearLoginPendingFlag,
  clearLogoutFlag,
  getLoginPendingAttemptId,
  hasLoginPendingFlag,
  hasLogoutFlag,
  LOGIN_PENDING_FLAG,
  resetLoginPendingForTests,
  resetLogoutWaitForTests,
  setLoginPendingFlag,
  setLogoutFlag,
  setServerSession,
} from '../session/sessionGate';
import { clearAccessToken, getAccessToken } from '../session/tokenStore';

describe('auth cookie race', () => {
  beforeEach(() => {
    resetLoginAuthForTests();
    resetLogoutWaitForTests();
    clearAccessToken();
    resetLoginPendingForTests();
    clearLogoutFlag();
    setServerSession(null);
    resetSharedRefresh();
    advanceSession();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    resetLoginAuthForTests();
    resetLogoutWaitForTests();
    vi.unstubAllGlobals();
    clearAccessToken();
    resetLoginPendingForTests();
    clearLogoutFlag();
    setServerSession(null);
    resetSharedRefresh();
  });

  it('aborts in-flight stale-cookie logout when a newer login is accepted', async () => {
    const fetchMock = vi.mocked(fetch);
    let logoutSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          logoutSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener(
            'abort',
            () => reject(Object.assign(new DOMException('Aborted', 'AbortError'), { name: 'AbortError' })),
            { once: true },
          );
        }),
    );

    discardStaleVerifyCookie();
    expect(hasLogoutFlag()).toBe(true);
    await vi.waitFor(() => {
      expect(logoutSignal).toBeDefined();
    });

    acceptLoginSession({
      access: 'fresh-access',
      access_expires_in: 900,
      session: 'fresh-sid',
    });
    expect(getAccessToken()).toBe('fresh-access');
    expect(hasLogoutFlag()).toBe(false);
    expect(logoutSignal!.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('does not start stale-cookie logout when a session is already open', () => {
    const fetchMock = vi.mocked(fetch);
    acceptLoginSession({
      access: 'fresh-access',
      access_expires_in: 900,
      session: 'fresh-sid',
    });
    discardStaleVerifyCookie();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('fresh-access');
  });

  it('starts cookie clear when select body cannot be read after headers', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes('/api/auth/otp/select-patient')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: async () => {
            throw new TypeError('body read failed');
          },
        } as unknown as Response;
      }
      if (path.includes('/api/auth/logout')) {
        return {
          ok: true,
          status: 204,
          statusText: 'No Content',
          headers: new Headers(),
          text: async () => '',
        } as unknown as Response;
      }
      throw new Error(`unexpected fetch ${path} ${init?.method ?? ''}`);
    });

    await expect(selectPatient('sel', 1)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(getAccessToken()).toBeNull();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/logout'))).toBe(true);
    });
    // Confirmed clear may drop the flag; incomplete login must not leave tokens.
    expect(getAccessToken()).toBeNull();
  });

  it('keeps logout flag when select body fails and cookie clear cannot confirm', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes('/api/auth/otp/select-patient')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: async () => {
            throw new TypeError('body read failed');
          },
        } as unknown as Response;
      }
      if (path.includes('/api/auth/logout')) {
        throw new TypeError('logout failed');
      }
      throw new Error(`unexpected fetch ${path}`);
    });

    await expect(selectPatient('sel', 1)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);

    // Phone-change path: no live select, but incomplete flag must resume clear.
    cancelLoginAttempt();
    await vi.waitFor(() => {
      const logoutCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/logout'));
      expect(logoutCalls.length).toBeGreaterThan(1);
    });
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
  });

  it('clears incomplete-login flag only after acceptLoginSession', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          success: true,
          data: { access: 'a1', access_expires_in: 900, session: 's1' },
        }),
    } as unknown as Response);

    const tok = await selectPatient('sel', 1);
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
    expect(getAccessToken()).toBeNull();
    acceptLoginSession(tok);
    expect(hasLoginPendingFlag()).toBe(false);
    expect(hasLogoutFlag()).toBe(false);
    expect(getAccessToken()).toBe('a1');
  });

  it('keeps incomplete-login flags when logout returns HTTP 503', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes('/api/auth/otp/select-patient')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: async () => {
            throw new TypeError('body read failed');
          },
        } as unknown as Response;
      }
      if (path.includes('/api/auth/logout')) {
        return {
          ok: false,
          status: 503,
          statusText: 'Service Unavailable',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: async () =>
            JSON.stringify({
              success: false,
              error_details: { code: 'INTERNAL', message: 'unavailable' },
            }),
        } as unknown as Response;
      }
      throw new Error(`unexpected fetch ${path}`);
    });

    await expect(selectPatient('sel', 1)).rejects.toMatchObject({ code: 'NETWORK' });
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/logout'))).toBe(true);
    });
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);

    await expect(logoutClearingFlag(null)).resolves.toBe('keep');
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
  });

  it('old cookie clear finishing during a new selectPatient does not drop new pending', async () => {
    const fetchMock = vi.mocked(fetch);
    let releaseLogout!: () => void;
    const logoutGate = new Promise<void>((r) => {
      releaseLogout = r;
    });
    let selectStarted = false;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes('/api/auth/logout')) {
        await logoutGate;
        return {
          ok: true,
          status: 204,
          statusText: 'No Content',
          headers: new Headers(),
          text: async () => '',
        } as unknown as Response;
      }
      if (path.includes('/api/auth/otp/select-patient')) {
        selectStarted = true;
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: async () =>
            JSON.stringify({
              success: true,
              data: { access: 'a2', access_expires_in: 900, session: 's2' },
            }),
        } as unknown as Response;
      }
      throw new Error(`unexpected fetch ${path}`);
    });

    discardStaleVerifyCookie();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/logout'))).toBe(true);
    });

    const selectPromise = selectPatient('sel', 2);
    await vi.waitFor(() => {
      expect(hasLoginPendingFlag()).toBe(true);
    });
    releaseLogout();
    const tok = await selectPromise;
    expect(selectStarted).toBe(true);
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
    expect(getAccessToken()).toBeNull();
    acceptLoginSession(tok);
    expect(hasLoginPendingFlag()).toBe(false);
    expect(getAccessToken()).toBe('a2');
  });

  it('rejects incomplete acceptLoginSession without clearing pending flags', () => {
    setLoginPendingFlag('attempt-1');
    setLogoutFlag();
    expect(() =>
      acceptLoginSession({ access: 'only-access' } as { access: string; access_expires_in: number }),
    ).toThrow();
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
    expect(getAccessToken()).toBeNull();

    expect(() =>
      acceptLoginSession({
        access: 'a',
        access_expires_in: 900,
      }),
    ).toThrow();
    expect(hasLoginPendingFlag()).toBe(true);
    expect(hasLogoutFlag()).toBe(true);
  });

  it('keeps shared login-pending in localStorage across clearLoginPendingFlag for another attempt', () => {
    setLoginPendingFlag('1');
    expect(getLoginPendingAttemptId()).toBe('1');
    expect(localStorage.getItem(LOGIN_PENDING_FLAG)).toBe('1');
    clearLoginPendingFlag('0');
    expect(hasLoginPendingFlag()).toBe(true);
    clearLoginPendingFlag('1');
    expect(hasLoginPendingFlag()).toBe(false);
    expect(localStorage.getItem(LOGIN_PENDING_FLAG)).toBeNull();
  });

  it('does not send selectPatient when login-pending storage write fails', async () => {
    const fetchMock = vi.mocked(fetch);
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === localStorage && key === LOGIN_PENDING_FLAG) {
        throw new DOMException('QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });

    await expect(selectPatient('sel', 1)).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(hasLoginPendingFlag()).toBe(false);
  });

  it('old logout that started without a pending mark does not clear a newer mark', async () => {
    const fetchMock = vi.mocked(fetch);
    let releaseLogout!: () => void;
    const logoutGate = new Promise<void>((r) => {
      releaseLogout = r;
    });

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes('/api/auth/logout')) {
        await logoutGate;
        return {
          ok: true,
          status: 204,
          statusText: 'No Content',
          headers: new Headers(),
          text: async () => '',
        } as unknown as Response;
      }
      throw new Error(`unexpected fetch ${path}`);
    });

    // Clear starts while no shared pending exists yet.
    expect(hasLoginPendingFlag()).toBe(false);
    discardStaleVerifyCookie();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/logout'))).toBe(true);
    });

    expect(setLoginPendingFlag('newer-attempt')).toBe(true);
    releaseLogout();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/logout')).length).toBe(1);
    });
    // Finishing the old clear must not wipe the mark that appeared later.
    expect(getLoginPendingAttemptId()).toBe('newer-attempt');
    expect(hasLoginPendingFlag()).toBe(true);
  });
});
