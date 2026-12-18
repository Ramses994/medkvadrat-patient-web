import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchStudyPdf, getLabPanels, getStudies, getVisitResult, getVisits } from '../api/client';
import {
  isStudyEscape,
  isStudyOpenDisabled,
  preventStudyContextMenu,
  publicStudyDateLabel,
  publicStudyDescription,
  publicStudyOpenError,
  publicStudyTitle,
  publicStudyUnavailableHint,
} from './studyView';
import type { Appointment, LabPanel, StudyItem, VisitResult } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { AppointmentCard } from '../ui/AppointmentCard';
import { ErrorBox } from '../ui/ErrorBox';
import { formatAppointmentWhen } from '../ui/datetime';
import { StudyPdfPages } from './studyPdfPages';
import { createVisitResultGate } from './visitResultGate';
import { protocolBlocks, protocolEmptyMessage } from './protocolView';
import { LabPanelList } from './LabPanelList';
import { HISTORY_SECTIONS, scrollToHistorySection, type HistorySectionId } from './historyNav';
import { paymentBadgeClass, serviceLines, visitReferrals, visitServices } from './visitExtrasView';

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

type HistoryScreenProps = {
  onGoHome?: () => void;
};

export function HistoryScreen({ onGoHome }: HistoryScreenProps) {
  const [years, setYears] = useState(1);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [result, setResult] = useState<VisitResult | null>(null);
  const [resultErr, setResultErr] = useState<string | null>(null);
  const [resultLoading, setResultLoading] = useState(false);
  const [studies, setStudies] = useState<StudyItem[] | null>(null);
  const [studyErr, setStudyErr] = useState(false);
  const [labs, setLabs] = useState<LabPanel[] | null>(null);
  const [labErr, setLabErr] = useState(false);
  const [openStudy, setOpenStudy] = useState<StudyItem | null>(null);
  const [studyData, setStudyData] = useState<Uint8Array | null>(null);
  const [studyViewErr, setStudyViewErr] = useState<string | null>(null);
  const [studyLoading, setStudyLoading] = useState(false);

  const gateRef = useRef(createVisitResultGate());
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const studyCloseRef = useRef<HTMLButtonElement | null>(null);
  const sourceCardRef = useRef<HTMLElement | null>(null);
  const studySourceRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<number, HTMLElement>());
  const studyBtnRefs = useRef(new Map<number, HTMLElement>());
  const sectionRefs = useRef(new Map<HistorySectionId, HTMLElement>());
  const studyGenRef = useRef(0);
  const studyAbortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (span: number) => {
    setErr(null);
    const to = moscowToday();
    const from = addYears(to, -span);
    try {
      const rows = await getVisits(ymd(from), ymd(to));
      setItems(rows);
      try {
        setStudies(await getStudies());
        setStudyErr(false);
      } catch (studyError) {
        if (isStaleSessionError(studyError)) return;
        setStudies([]);
        setStudyErr(true);
      }
      try {
        setLabs(await getLabPanels());
        setLabErr(false);
      } catch (labError) {
        if (isStaleSessionError(labError)) return;
        setLabs([]);
        setLabErr(true);
      }
    } catch (e) {
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    }
  }, []);

  useEffect(() => {
    void load(years);
  }, [load, years]);

  useEffect(() => {
    const gate = gateRef.current;
    return () => {
      studyGenRef.current += 1;
      studyAbortRef.current?.abort();
      studyAbortRef.current = null;
      gate.invalidate();
    };
  }, []);

  const closeStudy = useCallback(() => {
    studyGenRef.current += 1;
    studyAbortRef.current?.abort();
    studyAbortRef.current = null;
    setOpenStudy(null);
    setStudyViewErr(null);
    setStudyLoading(false);
    setStudyData(null);
    const source = studySourceRef.current;
    studySourceRef.current = null;
    queueMicrotask(() => {
      source?.focus();
    });
  }, []);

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
    if (openStudy !== null) {
      studyCloseRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (!isStudyEscape(e.key)) return;
        e.preventDefault();
        closeStudy();
      };
      window.addEventListener('keydown', onKey, true);
      return () => window.removeEventListener('keydown', onKey, true);
    }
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
  }, [openId, openStudy, closeResult, closeStudy]);

  const openStudyView = useCallback(async (item: StudyItem) => {
    if (isStudyOpenDisabled(item.availability)) return;
    const gen = studyGenRef.current + 1;
    studyGenRef.current = gen;
    studyAbortRef.current?.abort();
    const ac = new AbortController();
    studyAbortRef.current = ac;
    studySourceRef.current = studyBtnRefs.current.get(item.study_id) ?? null;
    setOpenStudy(item);
    setStudyViewErr(null);
    setStudyLoading(true);
    setStudyData(null);
    try {
      const blob = await fetchStudyPdf(item.study_id, { signal: ac.signal });
      if (studyGenRef.current !== gen) return;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (studyGenRef.current !== gen) return;
      setStudyData(bytes);
    } catch (e) {
      if (studyGenRef.current !== gen) return;
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : null;
      setStudyViewErr(publicStudyOpenError(ae ? { code: ae.code, status: ae.status } : null));
    } finally {
      if (studyGenRef.current === gen) setStudyLoading(false);
    }
  }, []);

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

  const jumpTo = useCallback((id: HistorySectionId) => {
    scrollToHistorySection(sectionRefs.current.get(id) ?? null);
  }, []);

  if (err) {
    return <ErrorBox code={err.code} status={err.status} onRetry={() => void load(years)} />;
  }
  if (!items) {
    return <p className="muted">Загружаем историю…</p>;
  }

  const services = visitServices(result);
  const referrals = visitReferrals(result);

  return (
    <section className="stack">
      <div className="row-between history-top-actions">
        <nav className="history-jump" aria-label="Разделы истории">
          {HISTORY_SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className="btn ghost"
              data-jump={section.id}
              onClick={() => jumpTo(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>
        {onGoHome ? (
          <button type="button" className="btn ghost" onClick={onGoHome}>
            Мои записи
          </button>
        ) : null}
      </div>

      <h2
        id="history-visits"
        className="heading-flush history-section"
        tabIndex={-1}
        ref={(node) => {
          if (node) sectionRefs.current.set('history-visits', node);
          else sectionRefs.current.delete('history-visits');
        }}
      >
        История
      </h2>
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
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Результат приёма"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-sticky-header row-between">
              <h3 className="heading-flush">Результат приёма</h3>
              <button type="button" className="btn" ref={closeBtnRef} onClick={closeResult}>
                Закрыть
              </button>
            </div>
            <div className="modal-body stack">
              {resultLoading ? <p className="muted">Загружаем…</p> : null}
              {resultErr ? <p className="error-text">{resultErr}</p> : null}
              {result ? (
                <>
                  <div>{formatAppointmentWhen(result.starts_at)}</div>
                  {result.doctor?.name ? <div>{result.doctor.name}</div> : null}
                  {result.exam_name ? <div className="muted">{result.exam_name}</div> : null}
                  {result.branch?.name ? <div className="muted">{result.branch.name}</div> : null}
                  {result.protocol_label ? <span className="badge">{result.protocol_label}</span> : null}
                  {protocolBlocks(result).length > 0 ? (
                    protocolBlocks(result).map((block) => (
                      <section key={block.title} className="stack">
                        <h4 className="heading-flush">{block.title}</h4>
                        <p className="visit-summary">{block.text}</p>
                      </section>
                    ))
                  ) : (
                    <p className="muted">{protocolEmptyMessage(result)}</p>
                  )}
                  {services.length > 0 ? (
                    <section className="stack" aria-label="Услуги">
                      <h4 className="heading-flush">Услуги</h4>
                      <ul className="visit-extra-list">
                        {services.map((row) => {
                          const meta = serviceLines(row);
                          return (
                            <li key={row.fm_billdet_id} className="visit-extra-item">
                              <div className="row-between">
                                <strong>{row.name}</strong>
                                <span className={paymentBadgeClass(row.payment_status)}>
                                  {row.payment_label || row.payment_status}
                                </span>
                              </div>
                              {meta.length > 0 ? (
                                <div className="visit-extra-meta">
                                  {meta.map((part) => (
                                    <span key={part}>{part}</span>
                                  ))}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ) : null}
                  {referrals.length > 0 ? (
                    <section className="stack" aria-label="Направления">
                      <h4 className="heading-flush">Направления</h4>
                      <ul className="visit-extra-list">
                        {referrals.map((row) => (
                          <li key={row.patdirec_id} className="visit-extra-item">
                            <div className="row-between">
                              <strong>{row.text}</strong>
                              <span className="badge">{row.status_label}</span>
                            </div>
                            <div className="visit-extra-meta">
                              {row.created_at ? <span>создано {row.created_at}</span> : null}
                              {row.ready_at ? <span>готово {row.ready_at}</span> : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <h3
        id="history-labs"
        className="heading-flush history-section"
        tabIndex={-1}
        ref={(node) => {
          if (node) sectionRefs.current.set('history-labs', node);
          else sectionRefs.current.delete('history-labs');
        }}
      >
        Анализы
      </h3>
      {labErr ? <p className="muted">Список анализов сейчас недоступен.</p> : null}
      {labs && labs.length === 0 && !labErr ? <p className="muted">Анализов в карте пока нет.</p> : null}
      {labs && labs.length > 0 ? <LabPanelList panels={labs} /> : null}

      <div className="row-between history-section-head">
        <h3
          id="history-studies"
          className="heading-flush history-section"
          tabIndex={-1}
          ref={(node) => {
            if (node) sectionRefs.current.set('history-studies', node);
            else sectionRefs.current.delete('history-studies');
          }}
        >
          Обследования
        </h3>
        {onGoHome ? (
          <button type="button" className="btn ghost" onClick={onGoHome}>
            Мои записи
          </button>
        ) : null}
      </div>
      {studyErr ? (
        <div className="stack">
          <p className="muted">Список обследований сейчас недоступен.</p>
          <button type="button" className="btn ghost" onClick={() => void load(years)}>
            Повторить
          </button>
        </div>
      ) : null}
      {studies && studies.length === 0 && !studyErr ? (
        <p className="muted">PDF-вложений обследований нет.</p>
      ) : null}
      {studies?.map((item) => {
        const openDisabled = isStudyOpenDisabled(item.availability);
        const unavailableHint = publicStudyUnavailableHint(item.availability);
        return (
          <div key={item.study_id} className="row-between study-row">
            <div className="stack study-row-meta">
              <span className="muted">{publicStudyDateLabel(item.study_date)}</span>
              <span>{publicStudyDescription(item)}</span>
              {unavailableHint ? <span className="muted">{unavailableHint}</span> : null}
            </div>
            <button
              type="button"
              className="btn study-view-btn"
              disabled={openDisabled}
              aria-disabled={openDisabled}
              aria-label={
                openDisabled
                  ? `${publicStudyDescription(item)} — вложение недоступно`
                  : `Смотреть: ${publicStudyDescription(item)}`
              }
              ref={(node) => {
                if (node) studyBtnRefs.current.set(item.study_id, node);
                else studyBtnRefs.current.delete(item.study_id);
              }}
              onClick={() => void openStudyView(item)}
            >
              Смотреть
            </button>
          </div>
        );
      })}

      {openStudy !== null ? (
        <div className="modal-backdrop" role="presentation">
          <div
            className="modal-panel stack study-view"
            role="dialog"
            aria-modal="true"
            aria-label={publicStudyTitle(openStudy.title)}
            onContextMenu={preventStudyContextMenu}
            onDragStart={preventStudyContextMenu}
            onKeyDown={(e) => {
              if (!isStudyEscape(e.key)) return;
              e.preventDefault();
              closeStudy();
            }}
          >
            <div className="modal-sticky-header row-between">
              <h3 className="heading-flush">{publicStudyTitle(openStudy.title)}</h3>
              <div className="modal-header-actions">
                {onGoHome ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      closeStudy();
                      onGoHome();
                    }}
                  >
                    Мои записи
                  </button>
                ) : null}
                <button type="button" className="btn" ref={studyCloseRef} onClick={closeStudy}>
                  Закрыть
                </button>
              </div>
            </div>
            <div className="modal-body stack">
              {studyLoading ? <p className="muted">Загружаем…</p> : null}
              {studyViewErr ? (
                <div className="stack">
                  <p className="muted">{studyViewErr}</p>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => openStudy && void openStudyView(openStudy)}
                  >
                    Повторить
                  </button>
                </div>
              ) : null}
              {studyData ? <StudyPdfPages data={studyData} /> : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
