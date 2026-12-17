import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLogoutFlag, setServerSession } from '../session/sessionGate';
import { clearAccessToken, getAccessToken, setAccessToken } from '../session/tokenStore';
import { LoginScreen } from './LoginScreen';

const requestOtp = vi.fn();
const verifyOtp = vi.fn();
const selectPatient = vi.fn();
const discardStaleVerifyCookie = vi.fn();
const cancelLoginAttempt = vi.fn();
const awaitStaleCookieClear = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);

vi.mock('../api/client', () => {
  class ApiError extends Error {
    constructor(
      readonly code: string,
      readonly status: number,
      readonly retryable = false,
    ) {
      super(code);
    }
  }
  return {
    ApiError,
    requestOtp: (...args: unknown[]) => requestOtp(...args),
    verifyOtp: (...args: unknown[]) => verifyOtp(...args),
    selectPatient: (...args: unknown[]) => selectPatient(...args),
    discardStaleVerifyCookie: (...args: unknown[]) => discardStaleVerifyCookie(...args),
    cancelLoginAttempt: (...args: unknown[]) => cancelLoginAttempt(...args),
    awaitStaleCookieClear: (...args: unknown[]) => awaitStaleCookieClear(...args),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function setPhone(host: HTMLElement, digits: string) {
  const phone = host.querySelector('input[aria-label="Телефон"]') as HTMLInputElement;
  await act(async () => {
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    proto?.call(phone, digits);
    phone.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
}

function clickNamed(host: HTMLElement, name: string) {
  const btn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === name);
  if (!btn) throw new Error(`missing button ${name}`);
  btn.click();
}

async function startHeldVerify(host: HTMLElement, RootRender: Root) {
  requestOtp.mockResolvedValue({ request_id: 'req-1', ttl: 300, message: 'x', delivery: 'email' });
  let resolveVerify!: (v: unknown) => void;
  let rejectVerify!: (e: unknown) => void;
  const verifyPending = new Promise((resolve, reject) => {
    resolveVerify = resolve;
    rejectVerify = reject;
  });
  verifyOtp.mockImplementationOnce(() => verifyPending);

  await act(async () => {
    RootRender.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
  });
  await setPhone(host, '9000000000');
  await act(async () => {
    clickNamed(host, 'Получить код');
    await requestOtp.mock.results[0]?.value;
  });
  await flush();

  const codeInput = host.querySelector('input[aria-label="Код"]') as HTMLInputElement;
  expect(codeInput).not.toBeNull();
  await act(async () => {
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    proto?.call(codeInput, 'ABCDEF');
    codeInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    clickNamed(host, 'Войти');
  });
  await act(async () => {
    clickNamed(host, 'E-mail');
  });
  return { resolveVerify, rejectVerify, verifyPending };
}

const onTokens = vi.fn();
const onCandidates = vi.fn();

describe('LoginScreen stale OTP responses', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    requestOtp.mockReset();
    verifyOtp.mockReset();
    selectPatient.mockReset();
    discardStaleVerifyCookie.mockClear();
    cancelLoginAttempt.mockClear();
    awaitStaleCookieClear.mockClear();
    awaitStaleCookieClear.mockResolvedValue(undefined);
    onTokens.mockReset();
    onCandidates.mockReset();
    clearAccessToken();
    setServerSession(null);
    clearLogoutFlag();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    clearAccessToken();
    setServerSession(null);
    clearLogoutFlag();
  });

  it('ignores a late confirmed email send after phone change and a newer none attempt', async () => {
    let resolveFirst!: (v: unknown) => void;
    const first = new Promise((r) => {
      resolveFirst = r;
    });
    requestOtp
      .mockImplementationOnce(() => first)
      .mockResolvedValueOnce({ request_id: 'req-new', ttl: 300, message: 'x', delivery: 'none' });

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');

    await act(async () => {
      clickNamed(host, 'Получить код');
    });
    expect(requestOtp).toHaveBeenCalledTimes(1);

    await setPhone(host, '9000000001');
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[1]?.value;
    });
    await flush();
    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();

    await act(async () => {
      resolveFirst({ request_id: 'req-old', ttl: 300, message: 'x', delivery: 'email' });
      await first;
    });
    await flush();

    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();
    expect(onCandidates).not.toHaveBeenCalled();
  });

  it('clears code field on MAX_NOT_LINKED after a prior confirmed delivery', async () => {
    const { ApiError } = await import('../api/client');
    requestOtp
      .mockResolvedValueOnce({ request_id: 'req-ok', ttl: 300, message: 'x', delivery: 'max' })
      .mockRejectedValueOnce(new ApiError('MAX_NOT_LINKED', 404, false));

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');

    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    expect(host.querySelector('input[aria-label="Код"]')).not.toBeNull();

    await act(async () => {
      clickNamed(host, 'E-mail');
      clickNamed(host, 'MAX');
    });
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[1]?.value.catch(() => undefined);
    });
    await flush();

    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();
    expect(onCandidates).not.toHaveBeenCalled();
  });

  it('offers profile choice when verify returns multiple candidates', async () => {
    requestOtp.mockResolvedValue({ request_id: 'req-multi', ttl: 300, message: 'x', delivery: 'email' });
    verifyOtp.mockResolvedValue({
      select_token: 'sel-multi',
      patient_candidates: [
        { patient_id: 1587578, label: 'Профиль 1' },
        { patient_id: 1647765, label: 'Профиль 2' },
      ],
    });
    selectPatient.mockResolvedValue({ access: 'should-not', access_expires_in: 900, session: 'x' });

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    const codeInput = host.querySelector('input[aria-label="Код"]') as HTMLInputElement;
    await act(async () => {
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      proto?.call(codeInput, 'ABCDEF');
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      clickNamed(host, 'Войти');
      await verifyOtp.mock.results[0]?.value;
    });
    await flush();

    expect(selectPatient).not.toHaveBeenCalled();
    expect(onTokens).not.toHaveBeenCalled();
    expect(onCandidates).toHaveBeenCalledTimes(1);
    expect(onCandidates.mock.calls[0]?.[0]).toBe('sel-multi');
    expect(onCandidates.mock.calls[0]?.[1]).toHaveLength(2);
  });

  it('auto-selects email when verify returns exactly one candidate', async () => {
    requestOtp.mockResolvedValue({ request_id: 'req-one', ttl: 300, message: 'x', delivery: 'email' });
    verifyOtp.mockResolvedValue({
      select_token: 'sel-one',
      patient_candidates: [{ patient_id: 1587578, label: 'Профиль 1' }],
    });
    selectPatient.mockResolvedValue({ access: 'acc-one', access_expires_in: 900, session: 'sid-one' });

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'E-mail');
    });
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    const codeInput = host.querySelector('input[aria-label="Код"]') as HTMLInputElement;
    expect(codeInput).not.toBeNull();
    await act(async () => {
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      proto?.call(codeInput, 'ABCDEF');
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      clickNamed(host, 'Войти');
      await verifyOtp.mock.results[0]?.value;
      await selectPatient.mock.results[0]?.value;
    });
    await flush();

    expect(selectPatient).toHaveBeenCalledWith('sel-one', 1587578);
    expect(onCandidates).not.toHaveBeenCalled();
    expect(onTokens).toHaveBeenCalledTimes(1);
  });

  it('opens profile chooser for MAX even with one candidate', async () => {
    requestOtp.mockResolvedValue({ request_id: 'req-max-one', ttl: 300, message: 'x', delivery: 'max' });
    verifyOtp.mockResolvedValue({
      select_token: 'sel-max-one',
      patient_candidates: [{ patient_id: 1587578, label: 'Профиль 1' }],
    });
    selectPatient.mockResolvedValue({ access: 'should-not', access_expires_in: 900, session: 'x' });

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    const codeInput = host.querySelector('input[aria-label="Код"]') as HTMLInputElement;
    expect(codeInput).not.toBeNull();
    await act(async () => {
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      proto?.call(codeInput, 'ABCDEF');
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      clickNamed(host, 'Войти');
      await verifyOtp.mock.results[0]?.value;
    });
    await flush();

    expect(selectPatient).not.toHaveBeenCalled();
    expect(onCandidates).toHaveBeenCalledTimes(1);
    expect(onCandidates.mock.calls[0]?.[0]).toBe('sel-max-one');
    expect(onCandidates.mock.calls[0]?.[1]).toHaveLength(1);
  });

  it('discards late single-profile verify cookie when no newer session is open', async () => {
    const { resolveVerify, verifyPending } = await startHeldVerify(host, root);

    await act(async () => {
      resolveVerify({
        access: 'late-access',
        access_expires_in: 900,
        session: 'late-sid',
      });
      await verifyPending;
    });
    await flush();

    expect(onTokens).not.toHaveBeenCalled();
    expect(onCandidates).not.toHaveBeenCalled();
    expect(discardStaleVerifyCookie).toHaveBeenCalled();
  });

  it('keeps an already-open newer session when late verify succeeds', async () => {
    const { resolveVerify, verifyPending } = await startHeldVerify(host, root);
    setAccessToken('newer-access');
    setServerSession('newer-sid');

    await act(async () => {
      resolveVerify({
        access: 'late-access',
        access_expires_in: 900,
        session: 'late-sid',
      });
      await verifyPending;
    });
    await flush();

    expect(onTokens).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('newer-access');
  });

  it('keeps an already-open newer session when late verify fails', async () => {
    const { ApiError } = await import('../api/client');
    const { rejectVerify, verifyPending } = await startHeldVerify(host, root);
    setAccessToken('newer-access');
    setServerSession('newer-sid');

    await act(async () => {
      rejectVerify(new ApiError('OTP_INVALID', 401, false));
      await verifyPending.catch(() => undefined);
    });
    await flush();

    expect(onTokens).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('newer-access');
  });

  it('Назад resets intermediate OTP state to the start of the login screen', async () => {
    requestOtp.mockResolvedValue({ request_id: 'req-1', ttl: 300, message: 'x', delivery: 'email' });

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    expect(host.querySelector('input[aria-label="Код"]')).not.toBeNull();

    await act(async () => {
      clickNamed(host, 'Назад');
    });
    await flush();

    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();
    expect(cancelLoginAttempt).toHaveBeenCalled();
    expect(Array.from(host.querySelectorAll('button')).some((b) => (b.textContent ?? '').trim() === 'Назад')).toBe(
      false,
    );
  });

  it('Назад works during an in-flight initial send using generation gates', async () => {
    let resolveSend!: (v: unknown) => void;
    const sendPending = new Promise((resolve) => {
      resolveSend = resolve;
    });
    requestOtp.mockImplementationOnce(() => sendPending);

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'Получить код');
    });
    expect(Array.from(host.querySelectorAll('button')).some((b) => (b.textContent ?? '').trim() === 'Назад')).toBe(
      true,
    );

    await act(async () => {
      clickNamed(host, 'Назад');
    });
    await flush();
    expect(cancelLoginAttempt).toHaveBeenCalled();
    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();

    await act(async () => {
      resolveSend({ request_id: 'stale-req', ttl: 300, message: 'x', delivery: 'email' });
      await sendPending;
    });
    await flush();
    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();
  });

  it('Назад works during an in-flight verify using generation gates', async () => {
    requestOtp.mockResolvedValue({ request_id: 'req-1', ttl: 300, message: 'x', delivery: 'email' });
    let resolveVerify!: (v: unknown) => void;
    const verifyPending = new Promise((resolve) => {
      resolveVerify = resolve;
    });
    verifyOtp.mockImplementationOnce(() => verifyPending);

    await act(async () => {
      root.render(<LoginScreen onTokens={onTokens} onCandidates={onCandidates} />);
    });
    await setPhone(host, '9000000000');
    await act(async () => {
      clickNamed(host, 'Получить код');
      await requestOtp.mock.results[0]?.value;
    });
    await flush();
    const codeInput = host.querySelector('input[aria-label="Код"]') as HTMLInputElement;
    expect(codeInput).not.toBeNull();
    await act(async () => {
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      proto?.call(codeInput, 'ABCDEF');
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      clickNamed(host, 'Войти');
    });

    await act(async () => {
      clickNamed(host, 'Назад');
    });
    await flush();
    expect(host.querySelector('input[aria-label="Код"]')).toBeNull();
    expect(cancelLoginAttempt).toHaveBeenCalled();

    await act(async () => {
      resolveVerify({
        select_token: 'stale',
        patient_candidates: [{ patient_id: 1, label: 'X' }],
      });
      await verifyPending;
    });
    await flush();
    expect(onCandidates).not.toHaveBeenCalled();
    expect(onTokens).not.toHaveBeenCalled();
  });
});
