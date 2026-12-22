import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getCalendarDate, getCalendarMonth, getChartResult, getVisitResult, fetchStudyPdf } from '../api/client';
import type { CalendarDateDetail, CalendarDay, StudyItem, VisitResult } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { ErrorBox } from '../ui/ErrorBox';
import { isHolidayDate } from '../ui/holidayDates';
import { AppointmentCard } from '../ui/AppointmentCard';
import { publicStudyDescription, publicStudyDateLabel, isStudyOpenDisabled, publicStudyTitle, preventStudyContextMenu } from './studyView';
import { StudyPdfPages } from './studyPdfPages';
import { LabPanelList } from './LabPanelList';
import { visitKey } from './visitKey';
import { useSwipeClose } from '../ui/useSwipeClose';
import { ModalLayer } from '../ui/ModalLayer';
import { VisitResultDialog } from './VisitResultDialog';

type Props = {
  profileKey?: string;
  seasonal?: boolean;
  onOpenVisit?: (planningId: number) => void;
};

function moscowNow(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Moscow' }));
}

function ym(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function monthNavLabel(d: Date): string {
  const raw = d.toLocaleString('ru-RU', { month: 'long', year: 'numeric' }).replace(/\s*г\.?$/u, '');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function CalendarScreen({ profileKey = '', seasonal = false }: Props) {
  const today = useMemo(() => moscowNow(), []);
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [days, setDays] = useState<CalendarDay[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarDateDetail | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);
  const [result, setResult] = useState<VisitResult | null>(null);
  const [openStudy, setOpenStudy] = useState<StudyItem | null>(null);
  const [studyData, setStudyData] = useState<Uint8Array | null>(null);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultErr, setResultErr] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const studyCloseRef = useRef<HTMLButtonElement | null>(null);

  const monthKey = ym(cursor);
  const closeResult = () => {
    setResult(null);
    setResultLoading(false);
    setResultErr(null);
  };
  const closeStudy = () => {
    setOpenStudy(null);
    setStudyData(null);
  };
  const resultSwipe = useSwipeClose(closeResult);
  const studySwipe = useSwipeClose(closeStudy);

  const loadMonth = useCallback(async () => {
    setErr(null);
    try {
      setDays(await getCalendarMonth(monthKey));
    } catch (e) {
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    }
  }, [monthKey]);

  useEffect(() => {
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelected(null);
    setDetail(null);
    setDays(null);
    setResult(null);
    setOpenStudy(null);
    setStudyData(null);
  }, [profileKey, today]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth, profileKey]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarDay>();
    for (const d of days ?? []) map.set(d.date, d);
    return map;
  }, [days]);

  const grid = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startPad = (first.getDay() + 6) % 7;
    const lastDate = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    const cells: Array<{ key: string; day?: number }> = [];
    for (let i = 0; i < startPad; i++) cells.push({ key: `pad-${i}` });
    for (let d = 1; d <= lastDate; d++) {
      const date = `${monthKey}-${String(d).padStart(2, '0')}`;
      cells.push({ key: date, day: d });
    }
    return cells;
  }, [cursor, monthKey]);

  async function openDay(date: string) {
    setSelected(date);
    setDetail(null);
    try {
      setDetail(await getCalendarDate(date));
    } catch (e) {
      if (isStaleSessionError(e)) return;
      setDetail({ date, appointments: [], visits: [], analyses: [], studies: [] });
    }
  }

  function jumpToDate(raw: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return;
    const [y, m] = raw.split('-').map(Number);
    setCursor(new Date(y, m - 1, 1));
    void openDay(raw);
  }

  if (err) return <ErrorBox code={err.code} status={err.status} onRetry={() => void loadMonth()} />;
  if (!days) return <p className="muted">Загружаем календарь…</p>;

  return (
    <section className="stack">
      <div className="row-between calendar-toolbar">
        <button
          type="button"
          className="btn ghost"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
        >
          ← {monthNavLabel(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
        </button>
        <h2 className="heading-flush">{monthNavLabel(cursor)}</h2>
        <button
          type="button"
          className="btn ghost"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
        >
          {monthNavLabel(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} →
        </button>
      </div>
      <div className="row-between calendar-jump">
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            const now = moscowNow();
            setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
            setSelected(null);
            setDetail(null);
          }}
        >
          Сегодня
        </button>
        <label className="calendar-date-jump">
          Дата
          <input
            type="date"
            value={selected ?? ''}
            onChange={(e) => jumpToDate(e.target.value)}
          />
        </label>
      </div>
      <div className="calendar-legend" aria-label="Легенда календаря">
        <span><i className="dot appt" aria-hidden="true" /> запись</span>
        <span><i className="dot visit" aria-hidden="true" /> приём</span>
        <span><i className="dot lab" aria-hidden="true" /> анализы</span>
        <span><i className="dot study" aria-hidden="true" /> обследование</span>
      </div>
      <div className="calendar-grid" role="grid" aria-label="Календарь событий">
        {WEEKDAYS.map((w) => (
          <div key={w} className="calendar-dow muted">
            {w}
          </div>
        ))}
        {grid.map((cell) => {
          if (!cell.day) return <div key={cell.key} className="calendar-cell empty" />;
          const info = byDate.get(cell.key);
          const holiday = seasonal && isHolidayDate(cell.key);
          return (
            <button
              key={cell.key}
              type="button"
              className={`calendar-cell${holiday ? ' holiday' : ''}${selected === cell.key ? ' selected' : ''}${cell.key === ymd(today) ? ' today' : ''}`}
              aria-pressed={selected === cell.key}
              aria-current={selected === cell.key ? 'date' : undefined}
              onClick={() => void openDay(cell.key)}
            >
              <span>{cell.day}</span>
              <span className="calendar-dots" aria-hidden="true">
                {info?.types.includes('appointment') ? <i className="dot appt" /> : null}
                {info?.types.includes('visit') ? <i className="dot visit" /> : null}
                {info?.types.includes('analysis') ? <i className="dot lab" /> : null}
                {info?.types.includes('study') ? <i className="dot study" /> : null}
              </span>
            </button>
          );
        })}
      </div>
      {selected && detail ? (
        <div className="stack">
          <h3 className="heading-flush">События {selected}</h3>
          {detail.appointments.length + detail.visits.length + detail.analyses.length + detail.studies.length === 0 ? (
            <p className="muted">На эту дату событий нет.</p>
          ) : null}
          {detail.appointments.map((item) => (
            <AppointmentCard key={`a-${item.planning_id}`} item={item} />
          ))}
          {detail.visits.map((item) => (
            <AppointmentCard
              key={`v-${visitKey(item)}`}
              item={item}
              onOpen={async () => {
                setResult(null);
                setResultErr(null);
                setResultLoading(true);
                try {
                  if (item.planning_id > 0) setResult(await getVisitResult(item.planning_id));
                  else if (item.motconsu_id) setResult(await getChartResult(item.motconsu_id));
                  else setResultErr('Не удалось загрузить результат приёма. Попробуйте позже.');
                } catch {
                  setResultErr('Не удалось загрузить результат приёма. Попробуйте позже.');
                } finally {
                  setResultLoading(false);
                }
              }}
            />
          ))}
          {detail.analyses.length > 0 ? <LabPanelList panels={detail.analyses} /> : null}
          {detail.studies.map((item) => (
            <div key={item.study_id} className="row-between study-row">
              <div className="stack study-row-meta">
                <span className="muted">{publicStudyDateLabel(item.study_date)}</span>
                <span>{publicStudyDescription(item)}</span>
              </div>
              <button
                type="button"
                className="btn study-view-btn"
                disabled={isStudyOpenDisabled(item.availability)}
                onClick={async () => {
                  try {
                    setOpenStudy(item);
                    const blob = await fetchStudyPdf(item.study_id);
                    setStudyData(new Uint8Array(await blob.arrayBuffer()));
                  } catch {
                    setOpenStudy(null);
                    setStudyData(null);
                  }
                }}
              >
                Смотреть
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {result || resultLoading || resultErr ? (
        <VisitResultDialog
          result={result}
          loading={resultLoading}
          error={resultErr}
          closeRef={closeBtnRef}
          onClose={closeResult}
          swipeProps={resultSwipe}
        />
      ) : null}
      {openStudy && studyData ? (
        <ModalLayer
          label={publicStudyTitle(openStudy.title)}
          onClose={closeStudy}
          closeRef={studyCloseRef}
          className="stack study-view"
          onContextMenu={preventStudyContextMenu}
          swipeProps={studySwipe}
        >
          <div className="modal-sticky-header row-between">
            <h3 className="heading-flush">{publicStudyDescription(openStudy)}</h3>
            <button type="button" className="btn" ref={studyCloseRef} onClick={closeStudy}>
              Закрыть
            </button>
          </div>
          <div className="modal-body">
            <StudyPdfPages data={studyData} />
          </div>
        </ModalLayer>
      ) : null}
    </section>
  );
}
