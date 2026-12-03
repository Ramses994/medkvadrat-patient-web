import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getVisitResult, getVisits } from '../api/client';
import type { Appointment, VisitResult } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { AppointmentCard } from '../ui/AppointmentCard';
import { ErrorBox } from '../ui/ErrorBox';
import { formatAppointmentWhen } from '../ui/datetime';
import { createVisitResultGate } from './visitResultGate';

function moscowToday(): Date {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [y, m, d] = fmt.format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function ymd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addYears(d: Date, years: number): Date {
  const n = new Date(d.getTime());
  n.setUTCFullYear(n.getUTCFullYear() + years);
  return n;
}

export function HistoryScreen() {
  const [years, setYears] = useState(1);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [result, setResult] = useState<VisitResult | null>(null);
  const [resultErr, setResultErr] = useState<string | null>(null);
  const [resultLoading, setResultLoading] = useState(false);

  const gateRef = useRef(createVisitResultGate());
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const sourceCardRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<number, HTMLElement>());

  const load = useCallback(async (span: number) => {
    setErr(null);
    const to = moscowToday();
    const from = addYears(to, -span);
    try {
      const rows = await getVisits(ymd(from), ymd(to));
      setItems(rows);
    } catch (e) {
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    }
  }, []);

  useEffect(() => {
    void load(years);
  }, [load, years]);

  const closeResult = useCallback(() => {
    gateRef.current.invalidate();
    setOpenId(null);
    setResult(null);
    setResultErr(null);
    setResultLoading(false);
    const source = sourceCardRef.current;
    sourceCardRef.current = null;
    queueMicrotask(() => {
      source?.focus();
    });
  }, []);

  useEffect(() => {
    if (openId === null) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeResult();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openId, closeResult]);

  const openResult = useCallback(async (item: Appointment) => {
    const gen = gateRef.current.begin();
    sourceCardRef.current = cardRefs.current.get(item.planning_id) ?? null;
    setOpenId(item.planning_id);
    setResult(null);
    setResultErr(null);
    setResultLoading(true);
    try {
      const row = await getVisitResult(item.planning_id);
      if (!gateRef.current.isCurrent(gen)) return;
      setResult(row);
    } catch (e) {
      if (!gateRef.current.isCurrent(gen)) return;
      if (isStaleSessionError(e)) return;
      setResultErr('Не удалось загрузить результат приёма. Попробуйте позже.');
    } finally {
      if (gateRef.current.isCurrent(gen)) {
        setResultLoading(false);
      }
    }
  }, []);

  if (err) {
    return <ErrorBox code={err.code} status={err.status} onRetry={() => void load(years)} />;
  }
  if (!items) {
    return <p className="muted">Загружаем историю…</p>;
  }

  return (
    <section className="stack">
      <h2 className="heading-flush">История</h2>
      {items.length === 0 ? <p className="muted">Посещений за выбранный период нет</p> : null}
      {items.map((item) => (
        <AppointmentCard
          key={item.planning_id}
          item={item}
          onOpen={openResult}
          cardRef={(node) => {
            if (node) cardRefs.current.set(item.planning_id, node);
            else cardRefs.current.delete(item.planning_id);
          }}
        />
      ))}
      {years < 3 ? (
        <button
          type="button"
          className="btn"
          onClick={() => setYears((y) => Math.min(3, y + 1))}
        >
          Показать ещё год
        </button>
      ) : null}

      {openId !== null ? (
        <div className="modal-backdrop" role="presentation" onClick={closeResult}>
          <div
            className="modal-panel stack"
            role="dialog"
            aria-modal="true"
            aria-label="Результат приёма"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between">
              <h3 className="heading-flush">Результат приёма</h3>
              <button type="button" className="btn" ref={closeBtnRef} onClick={closeResult}>
                Закрыть
              </button>
            </div>
            {resultLoading ? <p className="muted">Загружаем…</p> : null}
            {resultErr ? <p className="error-text">{resultErr}</p> : null}
            {result ? (
              <>
                <div>{formatAppointmentWhen(result.starts_at)}</div>
                {result.doctor?.name ? <div>{result.doctor.name}</div> : null}
                {result.exam_name ? <div className="muted">{result.exam_name}</div> : null}
                {result.branch?.name ? <div className="muted">{result.branch.name}</div> : null}
                {result.protocol_label ? <span className="badge">{result.protocol_label}</span> : null}
                {result.summary_text ? (
                  <pre className="visit-summary">{result.summary_text}</pre>
                ) : (
                  <p className="muted">
                    {result.empty_message || 'Результат приёма пока не заполнен в медицинской карте.'}
                  </p>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
