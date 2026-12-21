import { useState } from 'react';
import {
  ApiError,
  awaitStaleCookieClear,
  cancelLoginAttempt,
  selectPatient,
  switchCard,
} from '../api/client';
import type { PatientCandidate, TokenPair } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { ErrorBox } from '../ui/ErrorBox';

type Props = {
  selectToken?: string;
  candidates: PatientCandidate[];
  onTokens: (tokens: TokenPair) => void;
  onBack: () => void;
  sessionSwitch?: boolean;
};

export function SelectProfileScreen({
  selectToken = '',
  candidates,
  onTokens,
  onBack,
  sessionSwitch = false,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);

  async function choose(id: number) {
    setErr(null);
    setBusy(true);
    try {
      const tok = sessionSwitch ? await switchCard(id) : await selectPatient(selectToken, id);
      onTokens(tok);
    } catch (e) {
      if (sessionSwitch) {
        const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
        setErr({ code: ae.code, status: ae.status });
        return;
      }
      if (isStaleSessionError(e)) {
        await awaitStaleCookieClear();
        cancelLoginAttempt();
        onBack();
        return;
      }
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
      await awaitStaleCookieClear();
      cancelLoginAttempt();
      onBack();
    } finally {
      setBusy(false);
    }
  }

  function back() {
    if (!sessionSwitch) cancelLoginAttempt();
    onBack();
  }

  return (
    <section className="panel stack">
      <h1 className="heading-flush">{sessionSwitch ? 'Сменить карту' : 'Выберите профиль'}</h1>
      <p className="muted">На этом номере несколько карточек. Выберите свою.</p>
      {candidates.map((c) => (
        <button
          key={c.patient_id}
          type="button"
          className="btn profile-choice"
          disabled={busy}
          onClick={() => void choose(c.patient_id)}
        >
          <strong>{c.label || 'Профиль'}</strong>
        </button>
      ))}
      <button type="button" className="btn ghost" disabled={busy} onClick={back}>
        Назад
      </button>
      {err ? <ErrorBox code={err.code} status={err.status} /> : null}
    </section>
  );
}
