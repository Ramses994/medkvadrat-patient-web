import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchStudyPdf, getChartResult, getLabPanels, getStudies, getVisitResult, getVisits } from '../api/client';
import {
  isStudyOpenDisabled,
  preventStudyContextMenu,
  publicStudyDateLabel,
  publicStudyDescription,
  publicStudyOpenError,
  publicStudyTitle,
  publicStudyUnavailableHint,
} from './studyView';
import type { Appointment, HistoryList, LabPanel, StudyItem, VisitResult } from '../api/types';
import { YearFilter } from '../ui/YearFilter';
import { isStaleSessionError } from '../session/sessionGate';
import { AppointmentCard } from '../ui/AppointmentCard';
import { ErrorBox } from '../ui/ErrorBox';
import { StudyPdfPages } from './studyPdfPages';
import { createVisitResultGate } from './visitResultGate';
import { LabPanelList } from './LabPanelList';
import { visitKey } from './visitKey';
import { useSwipeClose } from '../ui/useSwipeClose';
import { BackToTop } from '../ui/BackToTop';
import { ModalLayer } from '../ui/ModalLayer';
import { VisitResultDialog } from './VisitResultDialog';

function asHistoryList<T>(raw: T[] | HistoryList<T> | undefined): HistoryList<T> {
  if (Array.isArray(raw)) return { items: raw, available_years: [] };
  return { items: raw?.items ?? [], available_years: raw?.available_years ?? [] };
}

function mergeYears(a: number[], b: number[]): number[] {
  return [...new Set([...a, ...b])].sort((x, y) => y - x);
}

type HistoryScreenProps = {
  section?: 'visits' | 'labs' | 'studies' | 'all';
  profileKey?: string;
};

export function HistoryScreen({ section = 'all', profileKey = '' }: HistoryScreenProps) {
  const [yearFilter, setYearFilter] = useState<number | 'all'>('all');
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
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
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const studyBtnRefs = useRef(new Map<number, HTMLElement>());
  const studyGenRef = useRef(0);
  const studyAbortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (year: number | 'all') => {
    setErr(null);
    try {
      if (section === 'visits' || section === 'all') {
        const pack = asHistoryList(await getVisits({ year }));
        setItems(pack.items);
        setAvailableYears(pack.available_years);
      } else {
        setItems([]);
      }
      if (section === 'studies' || section === 'all') {
        try {
          const pack = asHistoryList(await getStudies(year));
          setStudies(pack.items);
          if (section === 'studies' || section === 'all') {
            setAvailableYears((prev) => (section === 'all' ? mergeYears(prev, pack.available_years) : pack.available_years));
          }
          setStudyErr(false);
        } catch (studyError) {
          if (isStaleSessionError(studyError)) return;
          setStudies([]);
          setStudyErr(true);
        }
      }
      if (section === 'labs' || section === 'all') {
        try {
          const pack = asHistoryList(await getLabPanels(year));
          setLabs(pack.items);
          if (section === 'labs') setAvailableYears(pack.available_years);
          if (section === 'all') setAvailableYears((prev) => mergeYears(prev, pack.available_years));
          setLabErr(false);
        } catch (labError) {
          if (isStaleSessionError(labError)) return;
          setLabs([]);
          setLabErr(true);
        }
      }
    } catch (e) {
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    }
  }, [section]);

  useEffect(() => {
    setYearFilter('all');
    setItems(null);
    setStudies(null);
    setLabs(null);
    setOpenId(null);
    setOpenStudy(null);
  }, [profileKey]);

  useEffect(() => {
    void load(yearFilter);
  }, [load, yearFilter, profileKey]);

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
    const key = visitKey(item);
    sourceCardRef.current = cardRefs.current.get(key) ?? null;
    setOpenId(key);
    setResult(null);
    setResultErr(null);
    setResultLoading(true);
    try {
      const row =
        item.planning_id > 0
          ? await getVisitResult(item.planning_id)
          : item.motconsu_id
            ? await getChartResult(item.motconsu_id)
            : null;
      if (!row) throw new ApiError('NOT_FOUND', 404, false);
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

  const resultSwipe = useSwipeClose(closeResult);
  const studySwipe = useSwipeClose(closeStudy);

  if (err) {
    return <ErrorBox code={err.code} status={err.status} onRetry={() => void load(yearFilter)} />;
  }
  if (!items) {
    return <p className="muted">Загружаем историю…</p>;
  }

  const showVisits = section === 'visits' || section === 'all';
  const showLabs = section === 'labs' || section === 'all';
  const showStudies = section === 'studies' || section === 'all';

  return (
    <section className="stack">
      {showVisits || showStudies || showLabs ? (
        <YearFilter years={availableYears} value={yearFilter} onChange={setYearFilter} />
      ) : null}

      {showVisits ? (
        <>
      <h2 id="history-visits" className="heading-flush history-section">
        История
      </h2>
      {items.length === 0 ? (
        <p className="muted">
          {yearFilter === 'all' ? 'Посещений пока нет' : 'Посещений за выбранный год нет'}
        </p>
      ) : null}
      {items.map((item) => (
        <AppointmentCard
          key={visitKey(item)}
          item={item}
          onOpen={openResult}
          cardRef={(node) => {
            const key = visitKey(item);
            if (node) cardRefs.current.set(key, node);
            else cardRefs.current.delete(key);
          }}
        />
      ))}
      {openId !== null ? (
        <VisitResultDialog
          result={result}
          loading={resultLoading}
          error={resultErr}
          closeRef={closeBtnRef}
          onClose={closeResult}
          swipeProps={resultSwipe}
        />
      ) : null}
      {showVisits ? <BackToTop /> : null}
        </>
      ) : null}

      {showLabs ? (
        <>
      <h3 id="history-labs" className="heading-flush history-section">
        Анализы
      </h3>
      {labErr ? <p className="muted">Список анализов сейчас недоступен.</p> : null}
      {labs && labs.length === 0 && !labErr ? (
        <p className="muted">{yearFilter === 'all' ? 'Анализов в карте пока нет.' : 'Анализов за выбранный год нет.'}</p>
      ) : null}
      {labs && labs.length > 0 ? <LabPanelList panels={labs} /> : null}
        </>
      ) : null}

      {showStudies ? (
        <>
      <h3 id="history-studies" className="heading-flush history-section">
        Обследования
      </h3>
      {studyErr ? (
        <div className="stack">
          <p className="muted">Список обследований сейчас недоступен.</p>
          <button type="button" className="btn ghost" onClick={() => void load(yearFilter)}>
            Повторить
          </button>
        </div>
      ) : null}
      {studies && studies.length === 0 && !studyErr ? (
        <p className="muted">{yearFilter === 'all' ? 'PDF-вложений обследований нет.' : 'Обследований за выбранный год нет.'}</p>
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
        </>
      ) : null}

      {openStudy !== null ? (
        <ModalLayer
          label={publicStudyTitle(openStudy.title)}
          onClose={closeStudy}
          closeRef={studyCloseRef}
          className="stack study-view"
          onContextMenu={preventStudyContextMenu}
          onDragStart={preventStudyContextMenu}
          swipeProps={studySwipe}
        >
          <div className="modal-sticky-header row-between">
            <h3 className="heading-flush">{publicStudyTitle(openStudy.title)}</h3>
            <div className="modal-header-actions">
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
        </ModalLayer>
      ) : null}
    </section>
  );
}
