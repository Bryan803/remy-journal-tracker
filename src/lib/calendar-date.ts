/** Stable user-calendar date helpers. DATE columns remain strings and never pass through Date/UTC conversion. */
export function assertDateKey(dateKey: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error(`Invalid calendar date key: ${dateKey}`);
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) throw new Error(`Invalid calendar date key: ${dateKey}`);
}

export function dateKeyFromTimestamp(timestamp: string, timeZone: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid timestamp: ${timestamp}`);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  const dateKey = `${part('year')}-${part('month')}-${part('day')}`;
  assertDateKey(dateKey);
  return dateKey;
}

/** Compatibility boundary for Date callers. The timezone is deliberately required. */
export function dateKeyFromDate(date: Date, timeZone: string): string {
  return dateKeyFromTimestamp(date.toISOString(), timeZone);
}

/** Converts a browser calendar tile to its visible YYYY-MM-DD label; never use this on the server. */
export function dateKeyFromCalendarTile(date: Date): string {
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  assertDateKey(dateKey);
  return dateKey;
}

export function addCalendarDays(dateKey: string, days: number): string {
  assertDateKey(dateKey);
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfCalendarMonth(dateKey: string): string {
  assertDateKey(dateKey);
  return `${dateKey.slice(0, 7)}-01`;
}

export function endOfCalendarMonth(dateKey: string): string {
  const startOfNextMonth = new Date(`${startOfCalendarMonth(dateKey)}T00:00:00.000Z`);
  startOfNextMonth.setUTCMonth(startOfNextMonth.getUTCMonth() + 1);
  return addCalendarDays(startOfNextMonth.toISOString().slice(0, 10), -1);
}
