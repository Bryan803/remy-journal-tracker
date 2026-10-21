// Self-contained pure helpers for the send-reminders Edge Function (Deno). NO Next/React/@ imports.
// These are faithful copies of the app's pure logic in src/lib/planner and src/lib/calendar-date.
// A sync test (tests/unit/lib/planner/edge-reminders-sync.test.ts) asserts collectDuePlannerReminders
// here stays in lockstep with the app version.

// ---- calendar-date subset ----
export function assertDateKey(dateKey: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error(`Invalid calendar date key: ${dateKey}`);
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) throw new Error(`Invalid calendar date key: ${dateKey}`);
}

export function addCalendarDays(dateKey: string, days: number): string {
  assertDateKey(dateKey);
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function calendarDaysBetween(startDateKey: string, endDateKey: string): number {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  return Math.round((Date.parse(`${endDateKey}T00:00:00.000Z`) - Date.parse(`${startDateKey}T00:00:00.000Z`)) / 86_400_000);
}

export function startOfCalendarWeek(dateKey: string): string {
  assertDateKey(dateKey);
  const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(dateKey, weekday === 0 ? -6 : 1 - weekday);
}

// ---- time: profile-local wall time → UTC instant (handles DST) ----
export function localDateTimeUtc(dateKey: string, time: string, timeZone: string): Date {
  assertDateKey(dateKey);
  const normalizedTime = time.slice(0, 5);
  let candidate = Date.parse(`${dateKey}T${normalizedTime}:00.000Z`);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(candidate));
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
    const localAsUtc = Date.parse(`${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}.000Z`);
    const desiredAsUtc = Date.parse(`${dateKey}T${normalizedTime}:00.000Z`);
    const corrected = candidate + desiredAsUtc - localAsUtc;
    if (corrected === candidate) break;
    candidate = corrected;
  }
  return new Date(candidate);
}

// ---- recurrence ----
export type PlannerWeekday = 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA';
export interface PlannerRecurrenceRule {
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval?: number;
  count?: number;
  until?: string;
  byWeekday?: PlannerWeekday[];
  byMonthDay?: number[];
  byMonth?: number[];
  byOrdinalWeekday?: { ordinal: number; weekday: PlannerWeekday }[];
  bySetPosition?: number[];
}

const WEEKDAYS: PlannerWeekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_EXPANSION_DAYS = 36_600;

function dateParts(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: WEEKDAYS[date.getUTCDay()] };
}
function monthDistance(start: string, value: string) {
  const a = dateParts(start); const b = dateParts(value);
  return (b.year - a.year) * 12 + b.month - a.month;
}
function daysInMonth(year: number, month: number) { return new Date(Date.UTC(year, month, 0)).getUTCDate(); }
function matchesMonthDay(dateKey: string, values: number[]) {
  const { year, month, day } = dateParts(dateKey); const total = daysInMonth(year, month);
  return values.some((value) => (value > 0 ? day === value : day === total + value + 1));
}
function matchesOrdinalWeekday(dateKey: string, rules: NonNullable<PlannerRecurrenceRule['byOrdinalWeekday']>) {
  const { year, month, day, weekday } = dateParts(dateKey); const total = daysInMonth(year, month);
  return rules.some((rule) => {
    if (weekday !== rule.weekday) return false;
    const ordinal = rule.ordinal > 0 ? Math.floor((day - 1) / 7) + 1 : -(Math.floor((total - day) / 7) + 1);
    return ordinal === rule.ordinal;
  });
}
function periodKey(dateKey: string, frequency: PlannerRecurrenceRule['frequency']) {
  if (frequency === 'YEARLY') return dateKey.slice(0, 4);
  if (frequency === 'MONTHLY') return dateKey.slice(0, 7);
  if (frequency === 'WEEKLY') {
    const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
    return addCalendarDays(dateKey, weekday === 0 ? -6 : 1 - weekday);
  }
  return dateKey;
}
function isCandidate(startDateKey: string, dateKey: string, rule: PlannerRecurrenceRule) {
  const interval = rule.interval ?? 1;
  const start = dateParts(startDateKey); const value = dateParts(dateKey);
  const distance = calendarDaysBetween(startDateKey, dateKey);
  if (distance < 0) return false;
  if (rule.frequency === 'DAILY' && distance % interval !== 0) return false;
  if (rule.frequency === 'WEEKLY') {
    const weekDistance = calendarDaysBetween(startOfCalendarWeek(startDateKey), startOfCalendarWeek(dateKey)) / 7;
    if (weekDistance % interval !== 0) return false;
    if (!(rule.byWeekday ?? [start.weekday]).includes(value.weekday)) return false;
  }
  if (rule.frequency === 'MONTHLY') {
    if (monthDistance(startDateKey, dateKey) % interval !== 0) return false;
    if (!rule.byMonthDay?.length && !rule.byOrdinalWeekday?.length && !rule.byWeekday?.length && value.day !== start.day) return false;
  }
  if (rule.frequency === 'YEARLY') {
    if ((value.year - start.year) % interval !== 0) return false;
    if (!(rule.byMonth ?? [start.month]).includes(value.month)) return false;
    if (!rule.byMonthDay?.length && !rule.byOrdinalWeekday?.length && !rule.byWeekday?.length && value.day !== start.day) return false;
  }
  if (rule.byMonth?.length && !rule.byMonth.includes(value.month)) return false;
  if (rule.byWeekday?.length && rule.frequency !== 'WEEKLY' && !rule.byWeekday.includes(value.weekday)) return false;
  if (rule.byMonthDay?.length && !matchesMonthDay(dateKey, rule.byMonthDay)) return false;
  if (rule.byOrdinalWeekday?.length && !matchesOrdinalWeekday(dateKey, rule.byOrdinalWeekday)) return false;
  return true;
}
function applySetPositions(dateKeys: string[], rule: PlannerRecurrenceRule) {
  if (!rule.bySetPosition?.length) return dateKeys;
  const grouped = new Map<string, string[]>();
  for (const dateKey of dateKeys) {
    const key = periodKey(dateKey, rule.frequency);
    grouped.set(key, [...(grouped.get(key) ?? []), dateKey]);
  }
  return [...grouped.values()].flatMap((group) => rule.bySetPosition!.flatMap((position) => {
    const index = position > 0 ? position - 1 : group.length + position;
    return group[index] ? [group[index]] : [];
  })).sort();
}
export function expandPlannerRecurrence(startDateKey: string, rule: PlannerRecurrenceRule | null, rangeStart: string, rangeEnd: string): string[] {
  assertDateKey(startDateKey); assertDateKey(rangeStart); assertDateKey(rangeEnd);
  if (rangeStart > rangeEnd) throw new Error('Recurrence range start must not be after its end.');
  if (!rule) return startDateKey >= rangeStart && startDateKey <= rangeEnd ? [startDateKey] : [];
  const effectiveEnd = rule.until && rule.until < rangeEnd ? rule.until : rangeEnd;
  if (effectiveEnd < startDateKey) return [];
  const distance = calendarDaysBetween(startDateKey, effectiveEnd);
  if (distance > MAX_EXPANSION_DAYS) throw new Error('Recurrence expansion exceeds the supported bound.');
  const candidates: string[] = [];
  for (let offset = 0; offset <= distance; offset += 1) {
    const dateKey = addCalendarDays(startDateKey, offset);
    if (isCandidate(startDateKey, dateKey, rule)) candidates.push(dateKey);
  }
  const positioned = applySetPositions(candidates, rule);
  const counted = rule.count ? positioned.slice(0, rule.count) : positioned;
  return counted.filter((dateKey) => dateKey >= rangeStart && dateKey <= rangeEnd);
}

// ---- reminder occurrence shape + collector (one-shot per offset) ----
export interface ReminderOccurrence {
  occurrenceKey: string;
  title: string;
  kind: 'event' | 'task' | 'habit' | 'note' | 'external';
  dateKey: string;
  isAllDay: boolean;
  startTime: string | null;
  reminderOffsets: number[];
}

export interface DuePlannerReminder {
  occurrenceKey: string;
  title: string;
  kind: ReminderOccurrence['kind'];
  offsetMinutes: number;
  fireAtIso: string;
  startsAtLabel: string;
  href: string;
}

export function collectDuePlannerReminders(
  occurrences: readonly ReminderOccurrence[],
  timeZone: string,
  previousTick: Date,
  now: Date,
): DuePlannerReminder[] {
  const prev = previousTick.getTime();
  const current = now.getTime();
  const due: DuePlannerReminder[] = [];
  for (const occurrence of occurrences) {
    if (!occurrence.reminderOffsets.length) continue;
    const start = localDateTimeUtc(occurrence.dateKey, occurrence.startTime ?? '00:00', timeZone);
    for (const offset of occurrence.reminderOffsets) {
      const fireAt = start.getTime() - offset * 60_000;
      if (fireAt > prev && fireAt <= current) {
        due.push({
          occurrenceKey: occurrence.occurrenceKey,
          title: occurrence.title,
          kind: occurrence.kind,
          offsetMinutes: offset,
          fireAtIso: new Date(fireAt).toISOString(),
          startsAtLabel: occurrence.isAllDay ? `${occurrence.dateKey} · All day` : `${occurrence.dateKey} · ${occurrence.startTime}`,
          href: `/planner?date=${occurrence.dateKey}&orientation=vertical`,
        });
      }
    }
  }
  return due;
}

/** Expands recurring planner_events into reminder occurrences over a small date window. */
export function expandEventOccurrences(
  events: {
    id: string;
    title: string;
    is_all_day: boolean;
    start_date: string;
    start_time: string | null;
    recurrence: PlannerRecurrenceRule | null;
    recurrence_until: string | null;
    reminder_offsets: number[];
  }[],
  rangeStart: string,
  rangeEnd: string,
): ReminderOccurrence[] {
  const occurrences: ReminderOccurrence[] = [];
  for (const event of events) {
    if (!event.reminder_offsets?.length) continue;
    const rule = event.recurrence ? { ...event.recurrence, until: event.recurrence_until ?? event.recurrence.until } : null;
    for (const dateKey of expandPlannerRecurrence(event.start_date, rule, rangeStart, rangeEnd)) {
      occurrences.push({
        occurrenceKey: `event:${event.id}:${dateKey}`,
        title: event.title,
        kind: 'event',
        dateKey,
        isAllDay: event.is_all_day,
        startTime: event.is_all_day ? null : event.start_time,
        reminderOffsets: event.reminder_offsets,
      });
    }
  }
  return occurrences;
}
