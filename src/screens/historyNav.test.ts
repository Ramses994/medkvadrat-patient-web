import { describe, expect, it, vi } from 'vitest';
import { HISTORY_SECTIONS, scrollToHistorySection } from './historyNav';

describe('historyNav', () => {
  it('lists the three history blocks', () => {
    expect(HISTORY_SECTIONS.map((s) => s.label)).toEqual(['История', 'Анализы', 'Обследования']);
  });

  it('scrolls and focuses the target section', () => {
    const el = document.createElement('h2');
    el.scrollIntoView = vi.fn();
    el.focus = vi.fn();
    scrollToHistorySection(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(el.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('ignores a missing target', () => {
    expect(() => scrollToHistorySection(null)).not.toThrow();
  });
});
