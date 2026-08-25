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

/** Completion/result writes are allowed for today and the past only. */
export function assertResultDateEditable(dateKey: string, todayKey: string): void {
  assertDateKey(dateKey);
  assertDateKey(todayKey);
  if (dateKey > todayKey) throw new Error('Future dates are planning-only.');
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

/** Moves by calendar months while retaining the closest valid day of month. */
export function addCalendarMonths(dateKey: string, months: number): string {
  assertDateKey(dateKey);
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

/** Returns the Monday date key for the ISO calendar week containing `dateKey`. */
export function startOfCalendarWeek(dateKey: string): string {
  assertDateKey(dateKey);
  const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(dateKey, weekday === 0 ? -6 : 1 - weekday);
}

export function calendarDaysBetween(startDateKey: string, endDateKey: string): number {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  return Math.round((Date.parse(`${endDateKey}T00:00:00.000Z`) - Date.parse(`${startDateKey}T00:00:00.000Z`)) / 86_400_000);
}

/** Formats a DATE key as a calendar label without deriving a date from UTC. */
export function formatCalendarDateKey(dateKey: string, options: Intl.DateTimeFormatOptions, locale = 'en-GB'): string {
  assertDateKey(dateKey);
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(new Date(`${dateKey}T00:00:00.000Z`));
}

/**
 * Resolves a profile-local midnight to its UTC instant. This is the one storage
 * query boundary that turns a date key into a timestamp; day identity remains a
 * string everywhere else. The iterative correction also handles DST offsets.
 */
export function localDayStartUtc(dateKey: string, timeZone: string): string {
  assertDateKey(dateKey);
  let candidate = Date.parse(`${dateKey}T00:00:00.000Z`);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(candidate));
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
    const localAsUtc = Date.parse(`${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}.000Z`);
    const offset = localAsUtc - candidate;
    const corrected = Date.parse(`${dateKey}T00:00:00.000Z`) - offset;
    if (corrected === candidate) return new Date(candidate).toISOString();
    candidate = corrected;
  }
  return new Date(candidate).toISOString();
}

export function localDayIntervalUtc(dateKey: string, timeZone: string): { start: string; end: string } {
  return { start: localDayStartUtc(dateKey, timeZone), end: localDayStartUtc(addCalendarDays(dateKey, 1), timeZone) };
}
