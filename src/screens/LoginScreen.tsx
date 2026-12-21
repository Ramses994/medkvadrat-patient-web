import { useEffect, useRef, useState } from 'react';
import {
  ApiError,
  awaitStaleCookieClear,
  cancelLoginAttempt,
  discardStaleVerifyCookie,
  requestOtp,
  selectPatient,
  verifyOtp,
} from '../api/client';
import type { OtpChannel, OtpVerifyResult, PatientCandidate, TokenPair } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { ErrorBox } from '../ui/ErrorBox';
import { HolidayBanner } from '../ui/HolidayBanner';
import { createOtpLoginGate } from '../ui/otpLoginGate';
import { otpCodeFieldOpen, otpCodeHint, showOtpEmailFallback } from '../ui/otpDelivery';
import { formatPhoneMask, sanitizeCode, toApiPhone } from '../ui/phone';

type Props = {
  onTokens: (tokens: TokenPair) => void;
  onCandidates: (selectToken: string, candidates: PatientCandidate[]) => void;
  seasonalNy?: boolean;
  clinicPhone?: string;
};

const RESEND_SEC = 60;

export function LoginScreen({ onTokens, onCandidates, seasonalNy = false, clinicPhone = '' }: Props) {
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

  function backToStart() {
    sendGate.current.invalidate();
    cancelLoginAttempt();
    verifyGate.current.invalidate();
    setBusy(false);
    resetOtpUi();
  }

  const showEmailFallback = showOtpEmailFallback({ delivery, errorCode: err?.code });
  const showCodeField = requestId !== null && otpCodeFieldOpen(delivery);
  const showBack =
    busy || showCodeField || showEmailFallback || delivery === 'none' || err != null;

  async function sendCode(nextChannel: OtpChannel = channel) {
    const apiPhone = toApiPhone(phone);
    if (!apiPhone) {
      setErr({ code: 'VALIDATION' });
      return;
    }
    const gen = sendGate.current.begin();
    cancelLoginAttempt();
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
        // Legacy one-shot verify may have set a cookie; two-phase web verify does not.
        if (res.access) discardStaleVerifyCookie();
        await awaitStaleCookieClear();
        return;
      }
      if (res.patient_candidates && res.patient_candidates.length > 0) {
        if (!res.select_token) {
          setErr({ code: 'INTERNAL', status: 500 });
          return;
        }
        // Always open SelectProfileScreen when more than one candidate (family phone).
        // MAX: also open for a single candidate so the profile is explicit.
        // Email: a sole candidate may silent-select.
        if (channel === 'max' || res.patient_candidates.length > 1) {
          onCandidates(res.select_token, res.patient_candidates);
          return;
        }
        const tok = await selectPatient(res.select_token, res.patient_candidates[0].patient_id);
        if (!verifyGate.current.isCurrent(gen)) {
          discardStaleVerifyCookie();
          await awaitStaleCookieClear();
          return;
        }
        onTokens(tok);
        return;
      }
      if (res.access) {
        onTokens(res);
        return;
      }
      setErr({ code: 'INTERNAL', status: 500 });
    } catch (e) {
      if (!verifyGate.current.isCurrent(gen) || isStaleSessionError(e)) {
        // Aborted after Set-Cookie may have landed; ensure clear finishes before UI moves on.
        discardStaleVerifyCookie();
        await awaitStaleCookieClear();
        return;
      }
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
      // Failed attempt after aborting a prior cookie-setting select: keep clear durable.
      await awaitStaleCookieClear();
    } finally {
      if (verifyGate.current.isCurrent(gen)) setBusy(false);
    }
  }

  return (
    <>
      <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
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
              cancelLoginAttempt();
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
              cancelLoginAttempt();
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
              cancelLoginAttempt();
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

      {showBack ? (
        <button type="button" className="btn ghost" onClick={backToStart}>
          Назад
        </button>
      ) : null}
    </section>
    </>
  );
}
