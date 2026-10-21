import { describe, expect, it } from 'vitest';
import { buildPlannerReminderCues, collectDuePlannerReminders } from '@/lib/planner/reminders';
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

describe('collectDuePlannerReminders', () => {
  // start 09:00Z, offset 30 → fireAt 08:30:00Z.
  const tick = (prev: string, now: string) =>
    collectDuePlannerReminders([occurrence], 'UTC', new Date(prev), new Date(now));

  it('fires exactly at the fireAt boundary (half-open: fireAt is included)', () => {
    expect(tick('2026-08-25T08:29:00Z', '2026-08-25T08:30:00Z')).toHaveLength(1);
  });

  it('does not fire before the boundary', () => {
    expect(tick('2026-08-25T08:28:00Z', '2026-08-25T08:29:59Z')).toEqual([]);
  });

  it('does not fire again once the boundary is in the past (previousTick excluded)', () => {
    // Boundary already passed in a prior tick (prev == fireAt), so this window must skip it.
    expect(tick('2026-08-25T08:30:00Z', '2026-08-25T08:31:00Z')).toEqual([]);
  });

  it('emits one entry per offset on a single occurrence', () => {
    const multi: PlannerOccurrence = { ...occurrence, reminderOffsets: [30, 10] };
    // Window wide enough to cover both fireAts (08:30 and 08:50).
    const due = collectDuePlannerReminders([multi], 'UTC', new Date('2026-08-25T08:00:00Z'), new Date('2026-08-25T09:00:00Z'));
    expect(due).toHaveLength(2);
    expect(due.map((r) => r.offsetMinutes).sort((a, b) => a - b)).toEqual([10, 30]);
  });

  it('handles all-day occurrences at local midnight', () => {
    const allDay: PlannerOccurrence = { ...occurrence, isAllDay: true, startTime: null, reminderOffsets: [60] };
    // start 00:00Z, offset 60 → fireAt previous day 23:00Z.
    const due = collectDuePlannerReminders([allDay], 'UTC', new Date('2026-08-24T22:59:00Z'), new Date('2026-08-24T23:00:00Z'));
    expect(due).toHaveLength(1);
    expect(due[0]?.startsAtLabel).toContain('All day');
  });

  it('returns nothing when the occurrence has no reminder offsets', () => {
    const none: PlannerOccurrence = { ...occurrence, reminderOffsets: [] };
    expect(collectDuePlannerReminders([none], 'UTC', new Date('2026-08-25T08:00:00Z'), new Date('2026-08-25T10:00:00Z'))).toEqual([]);
  });
});
