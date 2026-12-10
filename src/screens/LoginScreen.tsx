import { useEffect, useRef, useState } from 'react';
import { ApiError, logoutClearingFlag, requestOtp, verifyOtp } from '../api/client';
import type { OtpChannel, OtpVerifyResult, PatientCandidate, TokenPair } from '../api/types';
import { getServerSession, isStaleSessionError, setLogoutFlag } from '../session/sessionGate';
import { getAccessToken } from '../session/tokenStore';
import { ErrorBox } from '../ui/ErrorBox';
import { createOtpLoginGate } from '../ui/otpLoginGate';
import { otpCodeFieldOpen, otpCodeHint, showOtpEmailFallback } from '../ui/otpDelivery';
import { formatPhoneMask, sanitizeCode, toApiPhone } from '../ui/phone';

/** Drop a late verify Set-Cookie only when no newer session is already open. */
function discardStaleVerifyCookie(): void {
  if (getAccessToken() || getServerSession()) return;
  // Set flag before network so a failed logout still blocks cookie restore on reload.
  setLogoutFlag();
  void logoutClearingFlag(null);
}

type Props = {
  onTokens: (tokens: TokenPair) => void;
  onCandidates: (selectToken: string, candidates: PatientCandidate[]) => void;
};

const RESEND_SEC = 60;

export function LoginScreen({ onTokens, onCandidates }: Props) {
  const [phone, setPhone] = useState('+7');
  const [channel, setChannel] = useState<OtpChannel>('max');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<string | undefined>(undefined);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const sendGate = useRef(createOtpLoginGate());
  const verifyGate = useRef(createOtpLoginGate());

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  function resetOtpUi() {
    setRequestId(null);
    setDelivery(undefined);
    setCode('');
    setCooldown(0);
    setErr(null);
  }

  async function sendCode(nextChannel: OtpChannel = channel) {
    const apiPhone = toApiPhone(phone);
    if (!apiPhone) {
      setErr({ code: 'VALIDATION' });
      return;
    }
    const gen = sendGate.current.begin();
    verifyGate.current.invalidate();
    setBusy(true);
    setErr(null);
    setCode('');
    setRequestId(null);
    setDelivery(undefined);
    setCooldown(0);
    try {
      const res = await requestOtp(apiPhone, nextChannel);
      if (!sendGate.current.isCurrent(gen)) return;
      setChannel(nextChannel);
      setDelivery(res.delivery);
      if (!otpCodeFieldOpen(res.delivery)) {
        setRequestId(null);
        setCooldown(0);
        return;
      }
      setRequestId(res.request_id);
      setCooldown(RESEND_SEC);
    } catch (e) {
      if (!sendGate.current.isCurrent(gen)) return;
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
      setRequestId(null);
      setDelivery(undefined);
      setCode('');
      setCooldown(0);
    } finally {
      if (sendGate.current.isCurrent(gen)) setBusy(false);
    }
  }

  async function submitCode() {
    if (!requestId || !code) return;
    const gen = verifyGate.current.begin();
    setErr(null);
    setBusy(true);
    try {
      const res: OtpVerifyResult = await verifyOtp(requestId, code);
      if (!verifyGate.current.isCurrent(gen)) {
        // Late success may have set HttpOnly cookie; never revoke a newer open session.
        if (res.access) discardStaleVerifyCookie();
        return;
      }
      if (res.patient_candidates && res.patient_candidates.length > 0) {
        if (!res.select_token) {
          setErr({ code: 'INTERNAL', status: 500 });
          return;
        }
        onCandidates(res.select_token, res.patient_candidates);
        return;
      }
      if (res.access) {
        onTokens(res);
        return;
      }
      setErr({ code: 'INTERNAL', status: 500 });
    } catch (e) {
      // Late error must not clear an already-open newer session or trigger logout.
      if (!verifyGate.current.isCurrent(gen)) return;
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    } finally {
      if (verifyGate.current.isCurrent(gen)) setBusy(false);
    }
  }

  const showEmailFallback = showOtpEmailFallback({ delivery, errorCode: err?.code });
  const showCodeField = requestId !== null && otpCodeFieldOpen(delivery);

  return (
    <section className="panel stack">
      <h1 className="heading-flush">Вход</h1>
      <p className="muted">Введите номер телефона из карточки клиники.</p>

      <label>
        Телефон
        <input
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          onChange={(e) => {
            const next = formatPhoneMask(e.target.value);
            setPhone(next);
            if (next !== phone) {
              sendGate.current.invalidate();
              verifyGate.current.invalidate();
              setBusy(false);
              resetOtpUi();
            }
          }}
          aria-label="Телефон"
        />
      </label>

      <fieldset className="channel-pick">
        <legend className="muted">Канал доставки</legend>
        <div className="nav" role="radiogroup" aria-label="Канал доставки">
          <button
            type="button"
            className={channel === 'max' ? 'btn primary' : 'btn'}
            role="radio"
            aria-checked={channel === 'max'}
            onClick={() => {
              if (channel === 'max') return;
              sendGate.current.invalidate();
              verifyGate.current.invalidate();
              setBusy(false);
              setChannel('max');
              resetOtpUi();
            }}
          >
            MAX
          </button>
          <button
            type="button"
            className={channel === 'email' ? 'btn primary' : 'btn'}
            role="radio"
            aria-checked={channel === 'email'}
            onClick={() => {
              if (channel === 'email') return;
              sendGate.current.invalidate();
              verifyGate.current.invalidate();
              setBusy(false);
              setChannel('email');
              resetOtpUi();
            }}
          >
            E-mail
          </button>
        </div>
      </fieldset>

      <button
        type="button"
        className="btn primary"
        disabled={busy || cooldown > 0 || !toApiPhone(phone)}
        onClick={() => void sendCode()}
      >
        {cooldown > 0 ? `Повтор через ${cooldown} с` : 'Получить код'}
      </button>

      {delivery === 'none' && !showCodeField ? <p className="hint">{otpCodeHint('none')}</p> : null}

      {showCodeField ? (
        <>
          <p className="hint">{otpCodeHint(delivery)}</p>
          <label>
            Код
            <input
              inputMode="text"
              autoComplete="one-time-code"
              value={code}
              maxLength={64}
              onChange={(e) => setCode(sanitizeCode(e.target.value))}
              onPaste={(e) => {
                e.preventDefault();
                setCode(sanitizeCode(e.clipboardData.getData('text')));
              }}
              aria-label="Код"
            />
          </label>
          <button
            type="button"
            className="btn primary"
            disabled={busy || code.length === 0}
            onClick={() => void submitCode()}
          >
            Войти
          </button>
        </>
      ) : null}

      {err ? (
        <ErrorBox
          code={err.code}
          status={err.status}
          onRetry={err.status === 0 || (err.status !== undefined && err.status >= 500) ? () => void sendCode() : undefined}
        />
      ) : null}

      {showEmailFallback ? (
        <button
          type="button"
          className="btn"
          disabled={busy || !toApiPhone(phone)}
          onClick={() => void sendCode('email')}
        >
          Получить код на e-mail
        </button>
      ) : null}
    </section>
  );
}
