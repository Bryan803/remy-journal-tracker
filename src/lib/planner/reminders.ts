import { addCalendarDays, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { daysLate, formatLateBody } from '@/lib/lateness';
import { localDateTimeUtc } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerReminderCue } from '@/types/planner';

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
}

/**
 * One-shot-per-offset reminder collection for push delivery. Returns one entry per
 * (occurrence, reminderOffset) whose fire time (start − offset) falls within `(previousTick, now]`,
 * so a cron ticking every interval fires each reminder exactly once as its boundary passes.
 *
 * On a break day (the occurrence's local date) task/habit block reminders are suppressed; events still fire.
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
    if ((occurrence.kind === 'task' || occurrence.kind === 'habit') && breakDays?.has(occurrence.dateKey)) continue;
    const start = localDateTimeUtc(occurrence.dateKey, occurrence.startTime ?? '00:00', timeZone);
    for (const offset of occurrence.reminderOffsets) {
      const fireAt = start.getTime() - offset * 60_000;
      // A before-start reminder is stale once the item has started; offset 0 still fires in the window.
      if (offset > 0 && current >= start.getTime()) continue;
      // An after-start reminder is pointless once the block is done; events never carry isDone.
      if (offset < 0 && occurrence.isDone === true) continue;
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
 * Pairs each due nudge with an at-start (offset 0) reminder due in the same tick for the same item's occurrence today,
 * so the user gets one push ("Starting now · Late N days") instead of two. Unpaired reminders and nudges pass through.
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
    const reminder = reminders.find((item) => !paired.has(item) && item.offsetMinutes === 0 && item.itemKey === nudge.itemKey
      && dateKeyFromTimestamp(item.startsAtIso, timeZone) === todayKey);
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
export function formatStartingLateBody(startUtc: Date, now: Date, timeZone: string, days: number): string {
  return `${formatReminderBody(startUtc, now, timeZone)} · ${formatLateBody(days)}`;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MAX_TTL_SECONDS = 15 * 60;
const MIN_TTL_SECONDS = 60;

/** Reminder body computed at send time so a late cron delivery never claims "In N min" for a started item. */
export function formatReminderBody(startUtc: Date, now: Date, timeZone: string): string {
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
  occurrences: readonly PlannerOccurrence[],
  timeZone: string,
  now = new Date(),
): PlannerReminderCue[] {
  return occurrences.flatMap((occurrence): PlannerReminderCue[] => {
    if (!occurrence.reminderOffsets.length) return [];
    const start = localDateTimeUtc(occurrence.dateKey, occurrence.startTime ?? '00:00', timeZone);
    const end = occurrence.isAllDay
      ? localDateTimeUtc(addCalendarDays(occurrence.endDateKey, 1), '00:00', timeZone)
      : new Date(start.getTime() + (occurrence.durationMinutes ?? 0) * 60_000);
    const cueBegins = Math.min(...occurrence.reminderOffsets.map((offset) => start.getTime() - offset * 60_000));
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
