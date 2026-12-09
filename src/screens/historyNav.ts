export const HISTORY_SECTIONS = [
  { id: 'history-visits', label: 'История' },
  { id: 'history-labs', label: 'Анализы' },
  { id: 'history-studies', label: 'Обследования' },
] as const;

export type HistorySectionId = (typeof HISTORY_SECTIONS)[number]['id'];

/** Smoothly scrolls to a history block and moves keyboard focus to its heading. */
export function scrollToHistorySection(el: HTMLElement | null): void {
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (typeof el.focus === 'function') {
    el.focus({ preventScroll: true });
  }
}
