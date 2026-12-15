/** Resolve chrome profile-chip text; null means “do not update” (stale generation). */
export type ProfileChipResult =
  | { ok: true; select_label?: string | null }
  | { ok: false };

/** Chip value after logout / local session end (never keep a prior profile label). */
export const PROFILE_CHIP_CLEARED = '';

export function resolveProfileChip(
  gen: number,
  isCurrent: (g: number) => boolean,
  result: ProfileChipResult,
): string | null {
  if (!isCurrent(gen)) {
    return null;
  }
  if (!result.ok) {
    return PROFILE_CHIP_CLEARED;
  }
  return (result.select_label || '').trim();
}
