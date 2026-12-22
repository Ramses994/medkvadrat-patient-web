import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLabPanels } from '../api/client';
import { HistoryScreen } from './HistoryScreen';

const fetchStudyPdf = vi.fn();

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {
    readonly code = 'INTERNAL';
    readonly status = 500;
    readonly retryable = false;
  },
  getVisits: vi.fn(async () => ({ items: [], available_years: [2024] })),
  getStudies: vi.fn(async () => ({
    available_years: [2024],
    items: [
    {
      study_id: 4,
      kind: 'lab',
      title: 'КДЛ (Результат исследования)',
      description: 'КДЛ (Результат исследования) · 2',
      study_date: '2024-06-01T14:30:00',
    },
    ],
  })),
  getLabPanels: vi.fn(async () => ({
    available_years: [2026],
    items: [
      {
        patdirec_id: 3,
        panel_name: 'Общий анализ крови',
        ready_at: '2026-07-27 17:10',
        tests_count: 1,
        tests: [{ result_id: 9, name: 'Гемоглобин', value: '140', unit: 'г/л', norms: '120-160' }],
      },
    ],
  })),
  fetchStudyPdf: (...args: unknown[]) => fetchStudyPdf(...args),
  getVisitResult: vi.fn(),
  getChartResult: vi.fn(),
}));

vi.mock('./studyPdfPages', () => ({
  StudyPdfPages: ({ data }: { data: Uint8Array }) => (
    <div className="study-pages" data-bytes={String(data.byteLength)} />
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('History study viewer', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    fetchStudyPdf.mockReset();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = () => 'blob:study';
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:study');
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.restoreAllMocks();
  });

  async function renderHistory(): Promise<void> {
    await act(async () => {
      root.render(<HistoryScreen section="all" />);
    });
    await act(async () => {
      await Promise.resolve();
    });
  }

  it('shows the KDL label, blocks the context menu, and returns focus on Escape', async () => {
    fetchStudyPdf.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    await act(async () => {
      root.render(<HistoryScreen section="all" />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.textContent).toContain('КДЛ (Результат исследования) · 2');
    expect(host.textContent).toContain('01.06.2024 14:30');
    expect(host.textContent).toContain('Общий анализ крови');
    expect(host.textContent).not.toContain('Гемоглобин');
    const homeButtons = [...host.querySelectorAll('button')].filter((node) => node.textContent === 'Мои записи');
    expect(homeButtons).toHaveLength(0);
    const panel = [...host.querySelectorAll('button')].find((node) => node.textContent?.includes('Общий анализ крови'));
    await act(async () => {
      panel?.click();
    });
    expect(host.querySelector('table')).not.toBeNull();
    expect(host.textContent).toContain('140');
    expect(host.textContent).toContain('Референс');
    const button = [...host.querySelectorAll('button')].find((node) => node.textContent === 'Смотреть');
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expect(button?.className).toContain('study-view-btn');
    expect(button?.closest('.study-row')).not.toBeNull();
    button?.focus();
    await act(async () => {
      button?.click();
    });
    const dialog = document.body.querySelector('.study-view');
    expect(dialog).not.toBeNull();
    expect(document.body.querySelector('iframe')).toBeNull();
    expect(document.body.querySelector('.study-pages')?.getAttribute('data-bytes')).not.toBe('0');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Скачать');
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    dialog?.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    const modalHome = [...document.body.querySelectorAll('.study-view button')].find(
      (node): node is HTMLButtonElement => node instanceof HTMLButtonElement && node.textContent === 'Мои записи',
    );
    expect(modalHome).toBeUndefined();
    const closeBtn = [...document.body.querySelectorAll('.study-view button')].find(
      (node): node is HTMLButtonElement => node instanceof HTMLButtonElement && node.textContent === 'Закрыть',
    );
    await act(async () => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('.study-view')).toBeNull();
    await act(async () => {
      button?.click();
    });
    const reopened = document.body.querySelector('.study-view');
    expect(reopened).not.toBeNull();
    const pages = reopened?.querySelector('.study-pages') as HTMLElement | null;
    pages?.focus();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.body.querySelector('.study-view')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('aborts the pdf request on unmount without a blob URL', async () => {
    let signal: AbortSignal | undefined;
    let release!: (blob: Blob) => void;
    fetchStudyPdf.mockImplementation((_id: number, opts: { signal?: AbortSignal }) => {
      signal = opts?.signal;
      return new Promise<Blob>((resolve) => {
        release = resolve;
      });
    });
    await renderHistory();
    const button = [...host.querySelectorAll('button')].find((node) => node.textContent === 'Смотреть');
    await act(async () => {
      button?.click();
    });
    expect(signal?.aborted).toBe(false);
    release(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.body.querySelector('.study-pages')?.getAttribute('data-bytes')).not.toBe('0');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    await act(async () => {
      root.unmount();
    });
    expect(signal?.aborted).toBe(true);
  });

  it('counts out-of-range tests and draws three meter segments', async () => {
    vi.mocked(getLabPanels).mockResolvedValueOnce({
      available_years: [2026],
      items: [
        {
          patdirec_id: 4,
          panel_name: 'Смешанная панель',
          ready_at: '',
          tests_count: 3,
          tests: [
            { result_id: 1, name: 'В норме', value: '1', unit: 'г/л', norms: '1-2', in_range: true },
            { result_id: 2, name: 'Выше', value: '9', unit: 'г/л', norms: '1-2', in_range: false },
            { result_id: 3, name: 'Без отметки', value: '3', unit: '', norms: '' },
          ],
        },
      ],
    });
    await renderHistory();
    expect(host.textContent).toContain('3 показателей, 1 вне референса');
    const meter = host.querySelector('.lab-meter');
    expect(meter?.querySelectorAll('.lab-meter-in')).toHaveLength(1);
    expect(meter?.querySelectorAll('.lab-meter-out')).toHaveLength(1);
    expect(meter?.querySelectorAll('.lab-meter-rest')).toHaveLength(1);
  });

  it('renders an empty panel when tests is null', async () => {
    vi.mocked(getLabPanels).mockResolvedValueOnce({
      available_years: [],
      items: [
        { patdirec_id: 8, panel_name: 'Пустая панель', ready_at: '', tests_count: 0, tests: null },
        { patdirec_id: 9, panel_name: 'Без строк', ready_at: '', tests_count: 0, tests: [] },
      ],
    });
    await renderHistory();
    expect(host.textContent).toContain('Пустая панель');
    expect(host.textContent).toContain('Без строк');
    expect(host.textContent).not.toContain('Гемоглобин');
  });
});
