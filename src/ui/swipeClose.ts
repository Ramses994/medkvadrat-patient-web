export const SWIPE_CLOSE_PX = 72;

/** True when a pointer gesture passed the close threshold on the dominant axis. */
export function swipeShouldClose(dx: number, dy: number, threshold = SWIPE_CLOSE_PX): boolean {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax >= threshold && ax >= ay) return true;
  if (dy >= threshold && ay > ax) return true;
  return false;
}
