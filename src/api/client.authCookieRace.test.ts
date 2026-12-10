import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptLoginSession, discardStaleVerifyCookie, resetSharedRefresh } from './client';
import { advanceSession, clearLogoutFlag, hasLogoutFlag, setServerSession } from '../session/sessionGate';
import { clearAccessToken, getAccessToken } from '../session/tokenStore';

describe('auth cookie race', () => {
  beforeEach(() => {
    clearAccessToken();
    clearLogoutFlag();
    setServerSession(null);
    resetSharedRefresh();
    advanceSession();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearAccessToken();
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
});
