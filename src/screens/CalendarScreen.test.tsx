import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarScreen } from './CalendarScreen';

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {
    readonly code = 'INTERNAL';
    readonly status = 500;
    readonly retryable = false;
  },
  getCalendarMonth: vi.fn(async () => [{ date: '2026-12-31', types: ['visit'], count: 1 }]),
  getCalendarDate: vi.fn(async () => ({
    date: '2026-12-31',
    appointments: [],
    visits: [],
    analyses: [],
    studies: [],
  })),
  getVisitResult: vi.fn(),
  getChartResult: vi.fn(),
  fetchStudyPdf: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CalendarScreen', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('renders month grid and today button', async () => {
    await act(async () => {
      root.render(<CalendarScreen profileKey="p1" seasonal />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Сегодня');
    expect(host.querySelector('.calendar-grid')).not.toBeNull();
    expect(host.textContent).not.toContain('Предыдущий');
    expect(host.textContent).not.toContain('Следующий');
    expect(host.querySelector('input[type="date"]')).not.toBeNull();
    expect(host.textContent).toMatch(/←\s+\S+/);
    expect(host.textContent).toMatch(/\S+\s+→/);
  });
});
