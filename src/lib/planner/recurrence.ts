import { addCalendarDays, assertDateKey, calendarDaysBetween, startOfCalendarWeek } from '@/lib/calendar-date';
import type { PlannerRecurrenceRule, PlannerWeekday } from '@/types/planner';

const WEEKDAYS: PlannerWeekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_EXPANSION_DAYS = 36_600;

function dateParts(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: WEEKDAYS[date.getUTCDay()],
  };
}

function monthDistance(start: string, value: string) {
  const a = dateParts(start);
  const b = dateParts(value);
  return (b.year - a.year) * 12 + b.month - a.month;
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function matchesMonthDay(dateKey: string, values: number[]) {
  const { year, month, day } = dateParts(dateKey);
  const total = daysInMonth(year, month);
  return values.some((value) => (value > 0 ? day === value : day === total + value + 1));
}

function matchesOrdinalWeekday(dateKey: string, rules: NonNullable<PlannerRecurrenceRule['byOrdinalWeekday']>) {
  const { year, month, day, weekday } = dateParts(dateKey);
  const total = daysInMonth(year, month);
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

/** First and last day of the week, month or year holding dateKey (a daily rule's period is the day itself). */
function periodBounds(dateKey: string, frequency: PlannerRecurrenceRule['frequency']): [string, string] {
  const key = periodKey(dateKey, frequency);
  if (frequency === 'YEARLY') return [`${key}-01-01`, `${key}-12-31`];
  if (frequency === 'MONTHLY') return [`${key}-01`, `${key}-${daysInMonth(Number(key.slice(0, 4)), Number(key.slice(5, 7)))}`];
  return [key, frequency === 'WEEKLY' ? addCalendarDays(key, 6) : key];
}

function validateRule(rule: PlannerRecurrenceRule) {
  const interval = rule.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) throw new Error('Recurrence interval must be between 1 and 999.');
  if (rule.count !== undefined && (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > 10_000)) throw new Error('Recurrence count must be between 1 and 10,000.');
  if (rule.until) assertDateKey(rule.until);
  for (const value of rule.byMonthDay ?? []) if (!Number.isInteger(value) || value === 0 || value < -31 || value > 31) throw new Error('Month days must be between -31 and 31, excluding zero.');
  for (const value of rule.byMonth ?? []) if (!Number.isInteger(value) || value < 1 || value > 12) throw new Error('Months must be between 1 and 12.');
  for (const value of rule.bySetPosition ?? []) if (!Number.isInteger(value) || value === 0 || value < -366 || value > 366) throw new Error('Set positions must be between -366 and 366, excluding zero.');
  for (const value of rule.byOrdinalWeekday ?? []) if (!Number.isInteger(value.ordinal) || value.ordinal === 0 || value.ordinal < -5 || value.ordinal > 5) throw new Error('Weekday ordinals must be between -5 and 5, excluding zero.');
}

function isCandidate(startDateKey: string, dateKey: string, rule: PlannerRecurrenceRule) {
  const interval = rule.interval ?? 1;
  const start = dateParts(startDateKey);
  const value = dateParts(dateKey);
  const distance = calendarDaysBetween(startDateKey, dateKey);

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

/** Expands a supported recurrence over DATE keys. The returned range is inclusive. */
export function expandPlannerRecurrence(startDateKey: string, rule: PlannerRecurrenceRule | null, rangeStart: string, rangeEnd: string): string[] {
  assertDateKey(startDateKey); assertDateKey(rangeStart); assertDateKey(rangeEnd);
  if (rangeStart > rangeEnd) throw new Error('Recurrence range start must not be after its end.');
  if (!rule) return startDateKey >= rangeStart && startDateKey <= rangeEnd ? [startDateKey] : [];
  validateRule(rule);
  const effectiveEnd = rule.until && rule.until < rangeEnd ? rule.until : rangeEnd;
  if (effectiveEnd < startDateKey) return [];
  const distance = calendarDaysBetween(startDateKey, effectiveEnd);
  if (distance > MAX_EXPANSION_DAYS) throw new Error('Recurrence expansion exceeds the supported bound.');

  // Set positions count within whole periods, so a partly covered first or last period is still generated in full.
  const [firstDay, lastDay] = rule.bySetPosition?.length
    ? [periodBounds(startDateKey, rule.frequency)[0], periodBounds(effectiveEnd, rule.frequency)[1]]
    : [startDateKey, effectiveEnd];
  const candidates: string[] = [];
  for (let dateKey = firstDay; dateKey <= lastDay; dateKey = addCalendarDays(dateKey, 1)) {
    if (isCandidate(startDateKey, dateKey, rule)) candidates.push(dateKey);
  }
  const positioned = applySetPositions(candidates, rule).filter((dateKey) => dateKey >= startDateKey && dateKey <= effectiveEnd);
  const counted = rule.count ? positioned.slice(0, rule.count) : positioned;
  return counted.filter((dateKey) => dateKey >= rangeStart && dateKey <= rangeEnd);
}
