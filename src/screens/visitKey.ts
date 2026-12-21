import type { Appointment } from '../api/types';

export function visitKey(item: Appointment): string {
  if (item.planning_id > 0) return `p-${item.planning_id}`;
  return `c-${item.motconsu_id ?? 0}`;
}
