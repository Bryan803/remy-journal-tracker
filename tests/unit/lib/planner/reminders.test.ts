import { describe, expect, it } from 'vitest';
import { buildPlannerReminderCues } from '@/lib/planner/reminders';
import type { PlannerOccurrence } from '@/types/planner';

const occurrence: PlannerOccurrence = {
  id: 'event:1', occurrenceKey: 'event:1:2026-08-25', kind: 'event', sourceId: '1',
  title: 'Deep work', dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false,
  startTime: '09:00', durationMinutes: 60, colorToken: 'sage', calendarId: 'calendar',
  reminderOffsets: [30],
};

describe('buildPlannerReminderCues', () => {
  it('starts at the earliest reminder and remains through the item end', () => {
    expect(buildPlannerReminderCues([occurrence], 'UTC', new Date('2026-08-25T08:29:59Z'))).toEqual([]);
    expect(buildPlannerReminderCues([occurrence], 'UTC', new Date('2026-08-25T08:30:00Z'))).toHaveLength(1);
    expect(buildPlannerReminderCues([occurrence], 'UTC', new Date('2026-08-25T09:59:59Z'))).toHaveLength(1);
    expect(buildPlannerReminderCues([occurrence], 'UTC', new Date('2026-08-25T10:00:00Z'))).toEqual([]);
  });

  it('keeps profile-local wall time when calculating the window', () => {
    const cues = buildPlannerReminderCues([occurrence], 'Asia/Jakarta', new Date('2026-08-25T01:45:00Z'));
    expect(cues[0]?.startsAtLabel).toContain('09:00');
  });
});
