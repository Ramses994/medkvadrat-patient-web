import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSessionHooks, fetchStudyPdf, resetSharedRefresh } from './client';
import { advanceSession, clearLogoutFlag, setServerSession } from '../session/sessionGate';
import { clearAccessToken, setAccessToken } from '../session/tokenStore';

const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

function pdfResponse(): Response {
  return new Response(pdfBytes, {
    status: 200,
    headers: { 'Content-Type': 'application/pdf' },
  });
}

describe('fetchStudyPdf session', () => {
  beforeEach(() => {
    clearAccessToken();
    clearLogoutFlag();
    setServerSession(null);
    resetSharedRefresh();
    advanceSession();
    setAccessToken('access-1');
    vi.stubGlobal('fetch', vi.fn());
    configureSessionHooks({
      refresh: async () => false,
      onSessionLost: () => undefined,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearAccessToken();
    clearLogoutFlag();
    setServerSession(null);
    resetSharedRefresh();
  });

  it('discards a blob that finishes after advanceSession', async () => {
    let releaseBlob!: () => void;
    const blobGate = new Promise<void>((resolve) => {
      releaseBlob = resolve;
    });
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () => {
      const res = pdfResponse();
      const read = res.blob.bind(res);
      res.blob = async () => {
        await blobGate;
        return read();
      };
      return res;
    });

    const pending = fetchStudyPdf(4);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    advanceSession();
    releaseBlob();
    await expect(pending).rejects.toMatchObject({ name: 'StaleSessionError' });
  });

  it('retries once after 401 refresh', async () => {
    setAccessToken('expired');
    configureSessionHooks({
      refresh: async () => {
        setAccessToken('fresh');
        return true;
      },
      onSessionLost: () => undefined,
    });
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(pdfResponse());

    const blob = await fetchStudyPdf(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(blob.size).toBe(pdfBytes.byteLength);
    const [, second] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new Headers(second.headers).get('Authorization')).toBe('Bearer fresh');
  });

  it('passes AbortSignal through to fetch', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(pdfResponse());
    const ac = new AbortController();
    await fetchStudyPdf(4, { signal: ac.signal });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
