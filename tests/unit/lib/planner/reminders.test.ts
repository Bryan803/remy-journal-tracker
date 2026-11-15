import { describe, expect, it } from 'vitest';
import { firstMissedDateKey } from '@/lib/lateness';
import { buildPlannerReminderCues, collectDueNudges, collectDuePlannerReminders, formatReminderBody, reminderTtlSeconds, type NudgeCandidate } from '@/lib/planner/reminders';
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
    // Window wide enough to cover both fireAts (08:30 and 08:50) while still before the 09:00 start.
    const due = collectDuePlannerReminders([multi], 'UTC', new Date('2026-08-25T08:00:00Z'), new Date('2026-08-25T08:59:00Z'));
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

describe('collectDuePlannerReminders send-time rules', () => {
  it('drops positive-offset reminder when now >= start', () => {
    // fireAt 08:30Z is inside the window, but the item started at 09:00Z.
    const due = collectDuePlannerReminders([occurrence], 'UTC', new Date('2026-08-25T08:00:00Z'), new Date('2026-08-25T09:00:00Z'));
    expect(due).toEqual([]);
  });

  it('keeps offset-0 within catch-up window', () => {
    const zero: PlannerOccurrence = { ...occurrence, reminderOffsets: [0] };
    const due = collectDuePlannerReminders([zero], 'UTC', new Date('2026-08-25T08:55:00Z'), new Date('2026-08-25T09:00:00Z'));
    expect(due).toHaveLength(1);
    expect(due[0]?.startsAtIso).toBe('2026-08-25T09:00:00.000Z');
  });

  it('includes the occurrence start instant on due entries', () => {
    const due = collectDuePlannerReminders([occurrence], 'UTC', new Date('2026-08-25T08:29:00Z'), new Date('2026-08-25T08:30:00Z'));
    expect(due[0]?.startsAtIso).toBe('2026-08-25T09:00:00.000Z');
  });
});

describe('collectDuePlannerReminders after-start reminders', () => {
  // start 09:00Z; offset -30 → fireAt 09:30Z.
  const after: PlannerOccurrence = { ...occurrence, reminderOffsets: [-30] };

  it('negative offset fires after start', () => {
    const due = collectDuePlannerReminders([after], 'UTC', new Date('2026-08-25T09:29:00Z'), new Date('2026-08-25T09:30:00Z'));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ offsetMinutes: -30, fireAtIso: '2026-08-25T09:30:00.000Z', startsAtIso: '2026-08-25T09:00:00.000Z' });
    expect(collectDuePlannerReminders([after], 'UTC', new Date('2026-08-25T08:29:00Z'), new Date('2026-08-25T08:30:00Z'))).toEqual([]);
  });

  it('done block skips after-start', () => {
    const doneTask = { ...occurrence, occurrenceKey: 'task:b1:2026-08-25', kind: 'task' as const, reminderOffsets: [-30, 10], isDone: true };
    expect(collectDuePlannerReminders([doneTask], 'UTC', new Date('2026-08-25T09:29:00Z'), new Date('2026-08-25T09:30:00Z'))).toEqual([]);
    const before = collectDuePlannerReminders([doneTask], 'UTC', new Date('2026-08-25T08:49:00Z'), new Date('2026-08-25T08:50:00Z'));
    expect(before.map((r) => r.offsetMinutes)).toEqual([10]);
  });

  it('event after-start fires once regardless', () => {
    expect(collectDuePlannerReminders([after], 'UTC', new Date('2026-08-25T09:25:00Z'), new Date('2026-08-25T09:30:00Z'))).toHaveLength(1);
    expect(collectDuePlannerReminders([after], 'UTC', new Date('2026-08-25T09:30:00Z'), new Date('2026-08-25T09:35:00Z'))).toEqual([]);
  });
});

describe('collectDueNudges', () => {
  const candidate: NudgeCandidate = { itemKey: 'habit:h1', title: 'Clock-In', startTime: '09:00:00', lateSinceDateKey: '2026-03-05' };

  it('nudge once per day for daily habit missed 5 days (daysLate=5)', () => {
    const scheduled = Array.from({ length: 10 }, (_, i) => `2026-03-${String(i + 1).padStart(2, '0')}`);
    const lateSinceDateKey = firstMissedDateKey(scheduled, new Set(['2026-03-04']), '2026-03-10');
    const habit: NudgeCandidate = { ...candidate, lateSinceDateKey };
    const due = collectDueNudges([habit], 'UTC', new Date('2026-03-10T08:59:00Z'), new Date('2026-03-10T09:00:00Z'));
    expect(due).toEqual([{
      occurrenceKey: 'nudge:habit:h1:2026-03-10', itemKey: 'habit:h1', title: 'Clock-In', offsetMinutes: 0,
      fireAtIso: '2026-03-10T09:00:00.000Z', daysLate: 5, href: '/planner?date=2026-03-10&orientation=vertical',
    }]);
    expect(collectDueNudges([habit], 'UTC', new Date('2026-03-10T09:00:00Z'), new Date('2026-03-10T09:01:00Z'))).toEqual([]);
  });

  it('no nudge when lateSinceDateKey is null', () => {
    const caughtUp: NudgeCandidate = { ...candidate, lateSinceDateKey: null };
    expect(collectDueNudges([caughtUp], 'UTC', new Date('2026-03-10T08:00:00Z'), new Date('2026-03-10T10:00:00Z'))).toEqual([]);
  });

  it('no nudge when lateSinceDateKey is today', () => {
    const sameDay: NudgeCandidate = { ...candidate, lateSinceDateKey: '2026-03-10' };
    expect(collectDueNudges([sameDay], 'UTC', new Date('2026-03-10T08:00:00Z'), new Date('2026-03-10T10:00:00Z'))).toEqual([]);
  });

  it('nudge at local start time across DST', () => {
    const tz = 'America/New_York';
    const ny: NudgeCandidate = { ...candidate, startTime: '09:00', lateSinceDateKey: '2026-03-06' };
    // 2026-03-07 is EST (UTC-5): 09:00 local = 14:00Z.
    const saturday = collectDueNudges([ny], tz, new Date('2026-03-07T13:59:00Z'), new Date('2026-03-07T14:00:00Z'));
    expect(saturday.map(({ occurrenceKey, fireAtIso, daysLate }) => ({ occurrenceKey, fireAtIso, daysLate })))
      .toEqual([{ occurrenceKey: 'nudge:habit:h1:2026-03-07', fireAtIso: '2026-03-07T14:00:00.000Z', daysLate: 1 }]);
    // 2026-03-08 springs forward to EDT (UTC-4): 09:00 local = 13:00Z, not 14:00Z.
    const sunday = collectDueNudges([ny], tz, new Date('2026-03-08T12:59:00Z'), new Date('2026-03-08T13:00:00Z'));
    expect(sunday.map(({ occurrenceKey, fireAtIso, daysLate }) => ({ occurrenceKey, fireAtIso, daysLate })))
      .toEqual([{ occurrenceKey: 'nudge:habit:h1:2026-03-08', fireAtIso: '2026-03-08T13:00:00.000Z', daysLate: 2 }]);
    expect(collectDueNudges([ny], tz, new Date('2026-03-08T13:59:00Z'), new Date('2026-03-08T14:00:00Z'))).toEqual([]);
  });

  it('keys the nudge by the profile-local date, not the UTC date', () => {
    // Asia/Jakarta is UTC+7: 06:00 local on 2026-03-10 is 2026-03-09T23:00Z.
    const early: NudgeCandidate = { ...candidate, startTime: '06:00', lateSinceDateKey: '2026-03-08' };
    const due = collectDueNudges([early], 'Asia/Jakarta', new Date('2026-03-09T22:59:00Z'), new Date('2026-03-09T23:00:00Z'));
    expect(due.map(({ occurrenceKey, daysLate, href }) => ({ occurrenceKey, daysLate, href })))
      .toEqual([{ occurrenceKey: 'nudge:habit:h1:2026-03-10', daysLate: 2, href: '/planner?date=2026-03-10&orientation=vertical' }]);
  });
});

describe('formatReminderBody', () => {
  const start = new Date('2026-08-25T09:00:00Z');
  const at = (iso: string) => formatReminderBody(start, new Date(iso), 'UTC');

  it('formats in-N-min before start (rounded up)', () => {
    expect(at('2026-08-25T08:30:00Z')).toBe('In 30 min');
    expect(at('2026-08-25T08:57:30Z')).toBe('In 3 min');
    expect(at('2026-08-25T08:58:59Z')).toBe('In 2 min');
  });

  it('says starting now within a minute either side of start', () => {
    expect(at('2026-08-25T09:00:00Z')).toBe('Starting now');
    expect(at('2026-08-25T08:59:01Z')).toBe('Starting now');
    expect(at('2026-08-25T09:00:59Z')).toBe('Starting now');
  });

  it('says started N min ago after start and never "In"', () => {
    expect(at('2026-08-25T09:01:00Z')).toBe('Started 1 min ago');
    expect(at('2026-08-25T09:05:30Z')).toBe('Started 5 min ago');
    expect(at('2026-08-26T08:59:00Z')).toBe('Started 1439 min ago');
  });

  it('switches to Late N day(s) from 24h after start', () => {
    expect(at('2026-08-26T09:00:00Z')).toBe('Late 1 day');
    expect(at('2026-08-28T09:00:00Z')).toBe('Late 3 days');
  });

  it('computes late days on the profile-local calendar', () => {
    // 09:00Z start is 16:00 local (Jakarta, UTC+7); 24h later is the next local day.
    expect(formatReminderBody(start, new Date('2026-08-26T09:00:00Z'), 'Asia/Jakarta')).toBe('Late 1 day');
  });
});

describe('reminderTtlSeconds', () => {
  const start = new Date('2026-08-25T09:00:00Z');
  it('ttl clamps to time-until-start, floor 60', () => {
    expect(reminderTtlSeconds(start, new Date('2026-08-25T08:50:00Z'), 10)).toBe(600);
    expect(reminderTtlSeconds(start, new Date('2026-08-25T08:59:30Z'), 10)).toBe(60);
    expect(reminderTtlSeconds(start, new Date('2026-08-25T09:00:30Z'), 10)).toBe(60);
  });

  it('caps at 900 seconds', () => {
    expect(reminderTtlSeconds(start, new Date('2026-08-25T08:00:00Z'), 60)).toBe(900);
  });

  it('uses 900 for non-positive offsets', () => {
    expect(reminderTtlSeconds(start, new Date('2026-08-25T09:00:00Z'), 0)).toBe(900);
    expect(reminderTtlSeconds(start, new Date('2026-08-25T09:00:00Z'), -5)).toBe(900);
  });
});
