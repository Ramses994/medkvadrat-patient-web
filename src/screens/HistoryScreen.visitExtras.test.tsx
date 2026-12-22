import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryScreen } from './HistoryScreen';

const getVisitResult = vi.fn();

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {
    readonly code = 'INTERNAL';
    readonly status = 500;
    readonly retryable = false;
  },
  getVisits: vi.fn(async () => ({
    available_years: [2026, 2024],
    items: [
      {
        planning_id: 55,
        starts_at: '2026-09-02 11:00',
        state: 'done',
        is_waitlist: false,
        doctor: { name: 'Врач' },
        exam_name: 'Дерматолог',
      },
    ],
  })),
  getStudies: vi.fn(async () => ({ items: [], available_years: [] })),
  getLabPanels: vi.fn(async () => ({ items: [], available_years: [] })),
  getVisitResult: (...args: unknown[]) => getVisitResult(...args),
  getChartResult: vi.fn(),
  fetchStudyPdf: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('History visit extras and jump links', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    getVisitResult.mockReset();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  async function renderHistory(): Promise<void> {
    await act(async () => {
      root.render(<HistoryScreen section="visits" />);
    });
    await act(async () => {
      await Promise.resolve();
    });
  }

  it('shows year chips and has no duplicate Мои записи button', async () => {
    await renderHistory();
    expect(host.textContent).toContain('Все годы');
    expect(host.textContent).toContain('2026');
    expect(host.textContent).toContain('2024');
    const homeButtons = [...host.querySelectorAll('button')].filter((node) => node.textContent === 'Мои записи');
    expect(homeButtons).toHaveLength(0);
    expect(host.querySelector('#history-visits')).not.toBeNull();
  });

  it('keeps Close sticky and shows services with payment plus referrals', async () => {
    getVisitResult.mockResolvedValue({
      planning_id: 55,
      starts_at: '2026-09-02 11:00',
      arrived: true,
      has_protocol: true,
      protocol_label: 'Приём завершён',
      sections: [{ key: 'exam', title: 'Осмотр', text: 'ок' }],
      services: [
        {
          fm_billdet_id: 1,
          fm_bill_id: 2,
          name: 'Криодеструкция бородавки',
          quantity: 1,
          total_price: 2500,
          price_to_pay: 0,
          payment_status: 'paid',
          is_paid: true,
          payment_label: 'Оплачено',
        },
        {
          fm_billdet_id: 3,
          fm_bill_id: 2,
          name: 'Консультация',
          quantity: 1,
          total_price: 3000,
          price_to_pay: 3000,
          payment_status: 'unpaid',
          is_paid: false,
          payment_label: 'Не оплачено',
        },
      ],
      referrals: [
        {
          patdirec_id: 77,
          text: 'ОАК',
          status_label: 'Создано',
          created_at: '2026-07-08 10:00:00',
        },
      ],
    });
    await renderHistory();
    const card = host.querySelector('.card-clickable') as HTMLElement | null;
    expect(card).not.toBeNull();
    await act(async () => {
      card?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const dialog = document.body.querySelector('[aria-label="Результат приёма"]');
    expect(dialog?.querySelector('.modal-sticky-header')).not.toBeNull();
    expect(dialog?.querySelector('.modal-body')).not.toBeNull();
    expect(document.body.textContent).toContain('Криодеструкция бородавки');
    expect(document.body.textContent).toContain('Оплачено');
    expect(document.body.textContent).toContain('Не оплачено');
    expect(document.body.textContent).toContain('ОАК');
    expect(document.body.textContent).toContain('Создано');
    const close = [...document.body.querySelectorAll('button')].find((node) => node.textContent === 'Закрыть');
    expect(close?.closest('.modal-sticky-header')).not.toBeNull();
  });

  it('hides empty services and referrals blocks', async () => {
    getVisitResult.mockResolvedValue({
      planning_id: 55,
      starts_at: '2026-09-02 11:00',
      arrived: true,
      has_protocol: true,
      sections: [{ key: 'exam', title: 'Осмотр', text: 'ок' }],
      services: [],
      referrals: [],
    });
    await renderHistory();
    const card = host.querySelector('.card-clickable') as HTMLElement | null;
    await act(async () => {
      card?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.textContent).not.toContain('Услуги');
    expect(host.textContent).not.toContain('Направления');
  });
});
