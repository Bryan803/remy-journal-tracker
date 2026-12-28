// Self-contained pure helpers for the send-reminders Edge Function (Deno). NO Next/React/@ imports.
// These are faithful copies of the app's pure logic in src/lib/planner and src/lib/calendar-date.
// A sync test (tests/unit/lib/planner/edge-reminders-sync.test.ts) asserts collectDuePlannerReminders
// here stays in lockstep with the app version.

// Deno needs the .ts suffix; the app's tsconfig sets allowImportingTsExtensions so tsc (via the sync test) accepts it too.
import { daysLate, formatLateBody } from './lateness.ts';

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

// ---- break days (mirrors breakDaySet in src/lib/breaks) ----
/** Date keys (YYYY-MM-DD) that fall inside both a break and [rangeStart, rangeEnd]. */
export function breakDaySet(breaks: readonly { start_date: string; end_date: string }[], rangeStart: string, rangeEnd: string): Set<string> {
  const days = new Set<string>();
  for (const item of breaks) {
    const start = item.start_date > rangeStart ? item.start_date : rangeStart;
    const end = item.end_date < rangeEnd ? item.end_date : rangeEnd;
    for (let day = start; day <= end; day = addCalendarDays(day, 1)) days.add(day);
  }
  return days;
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
/** First and last day of the week, month or year holding dateKey (a daily rule's period is the day itself). */
function periodBounds(dateKey: string, frequency: PlannerRecurrenceRule['frequency']): [string, string] {
  const key = periodKey(dateKey, frequency);
  if (frequency === 'YEARLY') return [`${key}-01-01`, `${key}-12-31`];
  if (frequency === 'MONTHLY') return [`${key}-01`, `${key}-${daysInMonth(Number(key.slice(0, 4)), Number(key.slice(5, 7)))}`];
  return [key, frequency === 'WEEKLY' ? addCalendarDays(key, 6) : key];
}
function isCandidate(startDateKey: string, dateKey: string, rule: PlannerRecurrenceRule) {
  const interval = rule.interval ?? 1;
  const start = dateParts(startDateKey); const value = dateParts(dateKey);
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
export function expandPlannerRecurrence(startDateKey: string, rule: PlannerRecurrenceRule | null, rangeStart: string, rangeEnd: string): string[] {
  assertDateKey(startDateKey); assertDateKey(rangeStart); assertDateKey(rangeEnd);
  if (rangeStart > rangeEnd) throw new Error('Recurrence range start must not be after its end.');
  if (!rule) return startDateKey >= rangeStart && startDateKey <= rangeEnd ? [startDateKey] : [];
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

/** All-day offsets encode local clock minutes, rather than elapsed minutes across a DST change. */
export function reminderFireTime(dateKey: string, startTime: string | null, isAllDay: boolean, offset: number, timeZone: string): Date {
  if (!isAllDay) return new Date(localDateTimeUtc(dateKey, startTime ?? '00:00', timeZone).getTime() - offset * 60_000);
  const dayOffset = Math.floor(-offset / 1440);
  const minutes = -offset - dayOffset * 1440;
  const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return localDateTimeUtc(addCalendarDays(dateKey, dayOffset), time, timeZone);
}

export interface ReminderOccurrence {
  occurrenceKey: string;
  title: string;
  kind: 'event' | 'task' | 'habit' | 'note' | 'external';
  dateKey: string;
  isAllDay: boolean;
  startTime: string | null;
  reminderOffsets: number[];
  isDone?: boolean;
  isBreakDay?: boolean;
  isOneOff?: boolean;
  /** Blocks only: linked item `habit:<id>` / `task:<id>` (the nudge item key). */
  itemKey?: string;
}

export interface DuePlannerReminder {
  occurrenceKey: string;
  title: string;
  kind: ReminderOccurrence['kind'];
  offsetMinutes: number;
  fireAtIso: string;
  startsAtIso: string;
  startsAtLabel: string;
  href: string;
  /** Blocks only: linked item `habit:<id>` / `task:<id>` (the nudge item key). */
  itemKey?: string;
  isAllDay?: boolean;
  /** Intended calendar dates, independent of midnight DST gaps and delivery delays. */
  allDayDates?: { dateKey: string; fireDateKey: string };
}

/**
 * One-shot-per-offset reminder collection for push delivery. Returns one entry per
 * (occurrence, reminderOffset) whose fire time (start − offset) falls within `(previousTick, now]`,
 * so a cron ticking every interval fires each reminder exactly once as its boundary passes.
 *
 * Task and habit block reminders are suppressed on their occurrence's local break date; events still fire.
 *
 * Framework-free (no Next/React imports) so a Deno Edge Function can import it.
 */
export function collectDuePlannerReminders(
  occurrences: readonly (ReminderOccurrence & { isDone?: boolean; itemKey?: string })[],
  timeZone: string,
  previousTick: Date,
  now: Date,
  breakDays?: ReadonlySet<string>,
): DuePlannerReminder[] {
  const prev = previousTick.getTime();
  const current = now.getTime();
  const due: DuePlannerReminder[] = [];
  for (const occurrence of occurrences) {
    if (!occurrence.reminderOffsets.length) continue;
    if ((occurrence.kind === 'habit' || occurrence.kind === 'task') && (occurrence.isBreakDay || breakDays?.has(occurrence.dateKey))) continue;
    if ((occurrence.kind === 'habit' || occurrence.kind === 'task') && occurrence.isDone === true) continue;
    const start = localDateTimeUtc(occurrence.dateKey, occurrence.startTime ?? '00:00', timeZone);
    for (const offset of occurrence.reminderOffsets) {
      const fireAt = reminderFireTime(occurrence.dateKey, occurrence.startTime, occurrence.isAllDay, offset, timeZone).getTime();
      // A before-start reminder is stale once the item has started; offset 0 still fires in the window.
      if (!occurrence.isAllDay && offset > 0 && current >= start.getTime()) continue;
      // Half-open window (previousTick, now] — fires once when the boundary first passes.
      if (fireAt > prev && fireAt <= current) {
        due.push({
          occurrenceKey: occurrence.occurrenceKey,
          title: occurrence.title,
          kind: occurrence.kind,
          offsetMinutes: offset,
          fireAtIso: new Date(fireAt).toISOString(),
          startsAtIso: start.toISOString(),
          startsAtLabel: occurrence.isAllDay ? `${occurrence.dateKey} · All day` : `${occurrence.dateKey} · ${occurrence.startTime}`,
          href: `/planner?date=${occurrence.dateKey}&orientation=vertical`,
          ...(occurrence.itemKey ? { itemKey: occurrence.itemKey } : {}),
          ...(occurrence.isAllDay ? {
            isAllDay: true,
            allDayDates: { dateKey: occurrence.dateKey, fireDateKey: addCalendarDays(occurrence.dateKey, Math.floor(-offset / 1440)) },
          } : {}),
        });
      }
    }
  }
  return due;
}

export interface NudgeCandidate {
  /** Linked item, `habit:<habitId>` or `task:<taskId>`: one nudge per item per day, however many blocks it has. */
  itemKey: string;
  title: string;
  /** HH:MM or HH:MM:SS, profile-local. */
  startTime: string;
  /** Result of firstMissedDateKey. */
  lateSinceDateKey: string | null;
}

export interface DueNudge {
  occurrenceKey: string;
  itemKey: string;
  title: string;
  offsetMinutes: 0;
  fireAtIso: string;
  daysLate: number;
  href: string;
}

/**
 * One "Late N days" nudge per late item per profile-local day, fired at the candidate's local start time
 * when it falls within `(previousTick, now]`. `occurrenceKey` (`nudge:<itemKey>:<todayKey>`) is the dedupe key.
 * No nudges on a break day (profile-local today); the day count skips break days.
 */
export function collectDueNudges(
  candidates: readonly NudgeCandidate[],
  timeZone: string,
  previousTick: Date,
  now: Date,
  breakDays?: ReadonlySet<string>,
): DueNudge[] {
  const prev = previousTick.getTime();
  const current = now.getTime();
  const todayKey = dateKeyFromTimestamp(now.toISOString(), timeZone);
  if (breakDays?.has(todayKey)) return [];
  const due: DueNudge[] = [];
  for (const candidate of candidates) {
    if (candidate.lateSinceDateKey === null) continue;
    const days = daysLate(candidate.lateSinceDateKey, todayKey, breakDays);
    if (days < 1) continue;
    const fireAt = localDateTimeUtc(todayKey, candidate.startTime, timeZone).getTime();
    if (fireAt > prev && fireAt <= current) {
      due.push({
        occurrenceKey: `nudge:${candidate.itemKey}:${todayKey}`,
        itemKey: candidate.itemKey,
        title: candidate.title,
        offsetMinutes: 0,
        fireAtIso: new Date(fireAt).toISOString(),
        daysLate: days,
        href: `/planner?date=${todayKey}&orientation=vertical`,
      });
    }
  }
  return due;
}

export interface CombinedReminderNudge { reminder: DuePlannerReminder; nudge: DueNudge }

/**
 * Pairs each due nudge with a timed at-start reminder or an all-day on-the-day reminder in the same tick for
 * the same item's occurrence today, so the user gets one push. Unpaired reminders and nudges pass through.
 * Each nudge takes at most one reminder (the first); a second block of the same item still sends its own reminder.
 */
export function mergeAtStartNudges(
  reminders: readonly DuePlannerReminder[],
  nudges: readonly DueNudge[],
  todayKey: string,
  timeZone: string,
): { reminders: DuePlannerReminder[]; nudges: DueNudge[]; combined: CombinedReminderNudge[] } {
  const paired = new Set<DuePlannerReminder>();
  const combined: CombinedReminderNudge[] = [];
  const unpairedNudges: DueNudge[] = [];
  for (const nudge of nudges) {
    const reminder = reminders.find((item) => !paired.has(item) && item.itemKey === nudge.itemKey
      && (item.isAllDay ? item.offsetMinutes <= 0 && item.offsetMinutes > -1440 : item.offsetMinutes === 0)
      && (item.allDayDates?.dateKey ?? dateKeyFromTimestamp(item.startsAtIso, timeZone)) === todayKey);
    if (reminder) {
      paired.add(reminder);
      combined.push({ reminder, nudge });
    } else {
      unpairedNudges.push(nudge);
    }
  }
  return { reminders: reminders.filter((item) => !paired.has(item)), nudges: unpairedNudges, combined };
}

/** Body of a combined at-start + nudge push, computed at send time like formatReminderBody. */
export function formatStartingLateBody(startUtc: Date, now: Date, timeZone: string, days: number, isAllDay = false, allDayDates?: DuePlannerReminder['allDayDates']): string {
  return `${formatReminderBody(startUtc, now, timeZone, isAllDay, allDayDates)} · ${formatLateBody(days)}`;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MAX_TTL_SECONDS = 15 * 60;
const MIN_TTL_SECONDS = 60;

/** Timed wording uses send time; all-day wording uses the intended occurrence and reminder dates. */
export function formatReminderBody(startUtc: Date, now: Date, timeZone: string, isAllDay = false, allDayDates?: DuePlannerReminder['allDayDates']): string {
  if (isAllDay) {
    const startDay = allDayDates?.dateKey ?? dateKeyFromTimestamp(startUtc.toISOString(), timeZone);
    const today = allDayDates?.fireDateKey ?? dateKeyFromTimestamp(now.toISOString(), timeZone);
    const days = Math.round((Date.parse(`${startDay}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / DAY_MS);
    if (days === 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    if (days > 1) return `In ${days} days`;
    return formatLateBody(-days);
  }
  const delta = startUtc.getTime() - now.getTime();
  if (Math.abs(delta) < MINUTE_MS) return 'Starting now';
  if (delta > 0) return `In ${Math.ceil(delta / MINUTE_MS)} min`;
  const late = -delta;
  if (late < DAY_MS) return `Started ${Math.floor(late / MINUTE_MS)} min ago`;
  return formatLateBody(Math.max(1, daysLate(dateKeyFromTimestamp(startUtc.toISOString(), timeZone), dateKeyFromTimestamp(now.toISOString(), timeZone))));
}

/** Push TTL: a before-start reminder is useless once the item starts, so expire it then (60s–15min). */
export function reminderTtlSeconds(startUtc: Date, now: Date, offsetMinutes: number): number {
  if (offsetMinutes <= 0) return MAX_TTL_SECONDS;
  const secondsUntilStart = Math.floor((startUtc.getTime() - now.getTime()) / 1000);
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, secondsUntilStart));
}

// ---- occurrence expansion (mirrors src/lib/planner/occurrences.ts, reminder-relevant fields only) ----
interface EdgeEvent {
  id: string; title: string; is_all_day: boolean; start_date: string; start_time: string | null;
  recurrence: PlannerRecurrenceRule | null; recurrence_until: string | null; reminder_offsets: number[];
}
interface EdgeEventException {
  event_id: string; original_date: string; is_cancelled: boolean; moved_date: string | null;
  override_data: { title?: string; start_date?: string; start_time?: string | null } | null;
}
export interface EdgeBlock {
  id: string; source_type: 'task' | 'habit'; task_id: string | null; habit_id: string | null;
  is_all_day?: boolean; is_one_off?: boolean;
  start_date: string; start_time: string; reminder_offsets: number[]; quota_weekdays: number[];
}
export interface EdgeBlockException {
  block_id: string; original_date: string; is_skipped: boolean; moved_date: string | null; start_time: string | null;
}
export interface EdgeHabit {
  id: string; name: string; schedule_type: 'daily' | 'specific_days' | 'times_per_week' | 'every_x_days';
  schedule_config: { days?: number[]; interval?: number; start_date?: string }; created_at: string;
}

export function dateKeyFromTimestamp(timestamp: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(timestamp));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Break days (local date keys) are never due (mirrors the app's isHabitDueOnDate). */
export function isHabitDueOnDate(habit: EdgeHabit, dateKey: string, timeZone: string, breakDays?: ReadonlySet<string>): boolean {
  if (dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
  if (breakDays?.has(dateKey)) return false;
  switch (habit.schedule_type) {
    case 'daily': return true;
    case 'times_per_week': return false;
    case 'specific_days': return habit.schedule_config.days?.includes(new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()) ?? false;
    case 'every_x_days': {
      const { interval, start_date } = habit.schedule_config;
      if (!interval || !start_date || !Number.isInteger(interval) || interval < 1) return false;
      const difference = calendarDaysBetween(start_date, dateKey);
      return difference >= 0 && difference % interval === 0;
    }
  }
  return false;
}

export function expandEventOccurrences(
  events: EdgeEvent[], exceptions: EdgeEventException[], rangeStart: string, rangeEnd: string,
): ReminderOccurrence[] {
  return events.flatMap((event) => {
    if (!event.reminder_offsets?.length) return [];
    const own = exceptions.filter((item) => item.event_id === event.id);
    const byDate = new Map(own.map((item) => [item.original_date, item]));
    // Ending a series shortens recurrence_until and leaves its rule as is: whichever ends first applies.
    const seriesEnd = [event.recurrence?.until, event.recurrence_until].filter((key): key is string => Boolean(key)).sort()[0];
    const dates = expandPlannerRecurrence(event.start_date, event.recurrence && { ...event.recurrence, until: seriesEnd }, addCalendarDays(rangeStart, -2), rangeEnd);
    const movedIn = own.filter((item) => (!seriesEnd || item.original_date <= seriesEnd) && item.moved_date && item.moved_date >= rangeStart && item.moved_date <= rangeEnd && !dates.includes(item.original_date));
    return [...dates.map((dateKey) => ({ dateKey, exception: byDate.get(dateKey) })), ...movedIn.map((exception) => ({ dateKey: exception.original_date, exception }))]
      .flatMap(({ dateKey, exception }): ReminderOccurrence[] => {
        if (exception?.is_cancelled) return [];
        const override = exception?.override_data ?? {};
        return [{
          occurrenceKey: `event:${event.id}:${dateKey}`,
          title: override.title ?? event.title,
          kind: 'event',
          dateKey: override.start_date ?? exception?.moved_date ?? dateKey,
          isAllDay: event.is_all_day,
          startTime: event.is_all_day ? null : (override.start_time ?? event.start_time),
          reminderOffsets: event.reminder_offsets,
        }];
      });
  });
}

export function expandBlockOccurrences(
  blocks: EdgeBlock[], habits: Map<string, EdgeHabit>, taskNames: Map<string, string>,
  exceptions: EdgeBlockException[], rangeStart: string, rangeEnd: string, timeZone: string, breakDays?: ReadonlySet<string>,
): ReminderOccurrence[] {
  return blocks.flatMap((block) => {
    if (!block.reminder_offsets?.length) return [];
    const habit = block.habit_id ? habits.get(block.habit_id) : undefined;
    // Private and paused habits are not loaded; a moved session of one must stay silent too.
    if (block.source_type === 'habit' && !habit) return [];
    const itemKey = block.source_type === 'task' ? (block.task_id ? `task:${block.task_id}` : null) : (block.habit_id ? `habit:${block.habit_id}` : null);
    const occurs = (dateKey: string) => {
      if (block.source_type === 'task') return dateKey === block.start_date;
      if (!habit || dateKey < block.start_date || dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
      if (block.is_one_off) return dateKey === block.start_date;
      if (habit.schedule_type === 'times_per_week') return block.quota_weekdays.includes(new Date(`${dateKey}T00:00:00.000Z`).getUTCDay());
      return isHabitDueOnDate(habit, dateKey, timeZone);
    };
    const own = block.is_one_off ? [] : exceptions.filter((item) => item.block_id === block.id);
    const byDate = new Map(own.map((item) => [item.original_date, item]));
    const dates: string[] = [];
    for (let dateKey = rangeStart; dateKey <= rangeEnd; dateKey = addCalendarDays(dateKey, 1)) if (occurs(dateKey)) dates.push(dateKey);
    const movedIn = own.filter((item) => item.moved_date && item.moved_date >= rangeStart && item.moved_date <= rangeEnd && !dates.includes(item.original_date));
    return [...dates.map((dateKey) => ({ dateKey, exception: byDate.get(dateKey) })), ...movedIn.map((exception) => ({ dateKey: exception.original_date, exception }))]
      .flatMap(({ dateKey, exception }): ReminderOccurrence[] => {
        if (exception?.is_skipped) return [];
        const effectiveDate = exception?.moved_date ?? dateKey;
        if (habit && effectiveDate < dateKeyFromTimestamp(habit.created_at, timeZone)) return [];
        return [{
          occurrenceKey: `${block.source_type}:${block.id}:${dateKey}`,
          title: block.source_type === 'task' ? (block.task_id && taskNames.get(block.task_id)) || 'Task session' : habit?.name ?? 'Habit',
          kind: block.source_type,
          dateKey: effectiveDate,
          isAllDay: block.is_all_day ?? false,
          ...(block.is_one_off ? { isOneOff: true } : {}),
          ...(block.source_type === 'habit' && breakDays?.has(effectiveDate) ? { isBreakDay: true } : {}),
          startTime: block.is_all_day ? null : (exception?.start_time ?? block.start_time),
          reminderOffsets: block.reminder_offsets,
          ...(itemKey ? { itemKey } : {}),
        }];
      });
  });
}
