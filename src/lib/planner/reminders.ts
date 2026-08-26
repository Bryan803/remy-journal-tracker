import { addCalendarDays } from '@/lib/calendar-date';
import { localDateTimeUtc } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerReminderCue } from '@/types/planner';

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
