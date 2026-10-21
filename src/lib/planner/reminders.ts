import { addCalendarDays } from '@/lib/calendar-date';
import { localDateTimeUtc } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerReminderCue } from '@/types/planner';

export interface DuePlannerReminder {
  occurrenceKey: string;
  title: string;
  kind: PlannerOccurrence['kind'];
  offsetMinutes: number;
  fireAtIso: string;
  startsAtLabel: string;
  href: string;
}

/**
 * One-shot-per-offset reminder collection for push delivery. Returns one entry per
 * (occurrence, reminderOffset) whose fire time (start − offset) falls within `(previousTick, now]`,
 * so a cron ticking every interval fires each reminder exactly once as its boundary passes.
 *
 * Framework-free (no Next/React imports) so a Deno Edge Function can import it.
 */
export function collectDuePlannerReminders(
  occurrences: readonly PlannerOccurrence[],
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
      // Half-open window (previousTick, now] — fires once when the boundary first passes.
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
