import { useState } from 'react';
import {
  ApiError,
  awaitStaleCookieClear,
  cancelLoginAttempt,
  selectPatient,
} from '../api/client';
import type { PatientCandidate, TokenPair } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { ErrorBox } from '../ui/ErrorBox';

type Props = {
  selectToken: string;
  candidates: PatientCandidate[];
  onTokens: (tokens: TokenPair) => void;
  onBack: () => void;
};

export function SelectProfileScreen({ selectToken, candidates, onTokens, onBack }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);

  async function choose(id: number) {
    setErr(null);
    setBusy(true);
    try {
      const tok = await selectPatient(selectToken, id);
      onTokens(tok);
    } catch (e) {
      if (isStaleSessionError(e)) {
        await awaitStaleCookieClear();
        cancelLoginAttempt();
        onBack();
        return;
      }
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
      await awaitStaleCookieClear();
      // Drop candidates after a failed select (token consumed / expired / denied).
      cancelLoginAttempt();
      onBack();
    } finally {
      setBusy(false);
    }
  }

  function back() {
    cancelLoginAttempt();
    onBack();
  }

  return (
    <section className="panel stack">
      <h1 className="heading-flush">Выберите профиль</h1>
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
