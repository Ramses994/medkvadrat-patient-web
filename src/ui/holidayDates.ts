export const HOLIDAY_FROM = '2026-12-31';
export const HOLIDAY_TO = '2027-01-10';

export function isHolidayDate(ymd: string): boolean {
  return ymd >= HOLIDAY_FROM && ymd <= HOLIDAY_TO;
}
