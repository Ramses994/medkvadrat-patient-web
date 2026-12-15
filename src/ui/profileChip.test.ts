import { describe, expect, it, vi } from 'vitest';
import { PROFILE_CHIP_CLEARED, resolveProfileChip } from './profileChip';

describe('resolveProfileChip', () => {
  it('returns trimmed select_label for the active profile', () => {
    const isCurrent = vi.fn(() => true);
    expect(
      resolveProfileChip(1, isCurrent, { ok: true, select_label: '  Анна П.  ' }),
    ).toBe('Анна П.');
    expect(isCurrent).toHaveBeenCalledWith(1);
  });

  it('keeps an empty string when select_label is missing', () => {
    expect(resolveProfileChip(2, () => true, { ok: true })).toBe('');
    expect(resolveProfileChip(2, () => true, { ok: true, select_label: null })).toBe('');
  });

  it('clears the chip on load failure (no stale label)', () => {
    expect(resolveProfileChip(3, () => true, { ok: false })).toBe(PROFILE_CHIP_CLEARED);
  });

  it('clears the chip on logout / session end', () => {
    expect(PROFILE_CHIP_CLEARED).toBe('');
  });

  it('ignores a late response from a past session generation', () => {
    const isCurrent = (g: number) => g === 5;
    expect(resolveProfileChip(4, isCurrent, { ok: true, select_label: 'Старый' })).toBeNull();
    expect(resolveProfileChip(4, isCurrent, { ok: false })).toBeNull();
  });

  it('accepts a refresh result when generation is unchanged', () => {
    const gen = 7;
    const isCurrent = (g: number) => g === gen;
    expect(resolveProfileChip(gen, isCurrent, { ok: true, select_label: 'После refresh' })).toBe(
      'После refresh',
    );
  });
});
