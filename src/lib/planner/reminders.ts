import { addCalendarDays, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { daysLate, formatLateBody } from '@/lib/lateness';
import { localDateTimeUtc } from '@/lib/planner/time';
import { getWeeklyQuotaProgress } from '@/lib/habits/schedule-rules';
import { plannerBlockDoneCheck } from '@/lib/planner/block-status';
import type { PlannerOccurrence, PlannerReminderCue, PlannerWeekData } from '@/types/planner';

/** All-day offsets encode local clock minutes, rather than elapsed minutes across a DST change. */
export function reminderFireTime(dateKey: string, startTime: string | null, isAllDay: boolean, offset: number, timeZone: string): Date {
  if (!isAllDay) return new Date(localDateTimeUtc(dateKey, startTime ?? '00:00', timeZone).getTime() - offset * 60_000);
  const dayOffset = Math.floor(-offset / 1440);
  const minutes = -offset - dayOffset * 1440;
  const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return localDateTimeUtc(addCalendarDays(dateKey, dayOffset), time, timeZone);
}

export interface DuePlannerReminder {
  occurrenceKey: string;
  title: string;
  kind: PlannerOccurrence['kind'];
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
  occurrences: readonly (PlannerOccurrence & { isDone?: boolean; itemKey?: string })[],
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

export function buildPlannerReminderCues(
  occurrences: readonly (PlannerOccurrence & { isDone?: boolean })[],
  timeZone: string,
  now = new Date(),
): PlannerReminderCue[] {
  return occurrences.flatMap((occurrence): PlannerReminderCue[] => {
    if (!occurrence.reminderOffsets.length) return [];
    if (occurrence.isDone || occurrence.isBreakDay) return [];
    const start = localDateTimeUtc(occurrence.dateKey, occurrence.startTime ?? '00:00', timeZone);
    const end = occurrence.isAllDay
      ? localDateTimeUtc(addCalendarDays(occurrence.endDateKey, 1), '00:00', timeZone)
      : new Date(start.getTime() + (occurrence.durationMinutes ?? 0) * 60_000);
    const cueBegins = Math.min(...occurrence.reminderOffsets.map((offset) => reminderFireTime(occurrence.dateKey, occurrence.startTime, occurrence.isAllDay, offset, timeZone).getTime()));
    if (now.getTime() < cueBegins || now >= end) return [];
    return [{
      occurrenceKey: occurrence.occurrenceKey,
      title: occurrence.title,
      kind: occurrence.kind,
      startsAtLabel: occurrence.isAllDay ? `${occurrence.dateKey} · All day` : `${occurrence.dateKey} · ${occurrence.startTime}`,
      href: `/planner?date=${occurrence.dateKey}&orientation=vertical`,
    }];
  }).slice(0, 8);
}

/** Home and Planner use the same date-specific completion and met-week suppression as push reminders. */
export function buildPlannerReminderCuesFromWeek(data: Pick<PlannerWeekData, 'blocks' | 'blockTaskStatus' | 'habitCompletions' | 'blockHabits' | 'occurrences' | 'timeZone' | 'breakDays'>, now = new Date()) {
  const isDone = plannerBlockDoneCheck(data);
  const blocks = new Map(data.blocks.map((block) => [block.id, block]));
  const habits = new Map(data.blockHabits.map((habit) => [habit.id, habit]));
  const completions = Object.values(data.habitCompletions ?? {});
  const breakDays = new Set(data.breakDays ?? []);
  return buildPlannerReminderCues(data.occurrences.map((occurrence) => {
    const habitId = blocks.get(occurrence.sourceId)?.habit_id;
    const habit = occurrence.kind === 'habit' && habitId ? habits.get(habitId) : undefined;
    const progress = habit && !habit.allow_over_target ? getWeeklyQuotaProgress(habit, completions, occurrence.dateKey, data.timeZone, breakDays) : null;
    return { ...occurrence, isDone: isDone(occurrence) || Boolean(progress?.isMet) };
  }), data.timeZone, now);
}
