import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANNER_WORKING_HOURS, findNextFreeSlot, findTomorrowSlot, type FreeSlotQuery, type TomorrowSlotQuery } from '@/lib/planner/free-slots';
import { endDateForDuration } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

const MON = '2026-08-24';
const TUE = '2026-08-25';
const WED = '2026-08-26';

function occurrence(key: string, kind: PlannerOccurrenceKind, startTime: string, durationMinutes: number, dateKey = TUE): PlannerOccurrence {
  return {
    id: key, occurrenceKey: key, sourceId: `source-${key}`, kind, title: key,
    dateKey, endDateKey: endDateForDuration(dateKey, startTime, durationMinutes), isAllDay: false,
    startTime, durationMinutes, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

function allDay(key: string, kind: PlannerOccurrenceKind = 'event'): PlannerOccurrence {
  return { ...occurrence(key, kind, '00:00', 60), isAllDay: true, startTime: null, durationMinutes: null };
}

/** Monday morning in UTC, so every Tuesday/Wednesday query is a future day unless a test sets `now`. */
const BEFORE = new Date('2026-08-24T09:00:00Z');

function query(overrides: Partial<FreeSlotQuery> = {}): FreeSlotQuery {
  return {
    dateKey: TUE, durationMinutes: 30, items: [],
    workingHours: DEFAULT_PLANNER_WORKING_HOURS, now: BEFORE, timeZone: 'UTC',
    ...overrides,
  };
}

function tomorrowQuery(overrides: Partial<TomorrowSlotQuery> & Pick<TomorrowSlotQuery, 'preferredStartTime'>): TomorrowSlotQuery {
  return { ...query(), ...overrides };
}

describe('findNextFreeSlot', () => {
  it('returns the working-hours start on an empty future day', () => {
    expect(findNextFreeSlot(query())).toEqual({ dateKey: TUE, startTime: '07:00' });
  });

  it('searches from the working-hours start, skipping busy items, and lands on 5-minute marks', () => {
    const items = [occurrence('event', 'event', '07:00', 50), occurrence('task', 'task', '07:50', 22)];
    expect(findNextFreeSlot(query({ items }))).toEqual({ dateKey: TUE, startTime: '08:15' });
  });

  it('treats touching items as free', () => {
    const items = [occurrence('early', 'event', '07:00', 60), occurrence('late', 'event', '09:30', 60)];
    expect(findNextFreeSlot(query({ items, durationMinutes: 150 }))).toEqual({ dateKey: TUE, startTime: '10:30' });
    expect(findNextFreeSlot(query({ items, durationMinutes: 30 }))).toEqual({ dateKey: TUE, startTime: '08:00' });
  });

  it('needs a gap of the full duration', () => {
    const items = [occurrence('a', 'event', '07:00', 60), occurrence('b', 'event', '08:25', 60)];
    expect(findNextFreeSlot(query({ items, durationMinutes: 30 }))).toEqual({ dateKey: TUE, startTime: '09:25' });
    expect(findNextFreeSlot(query({ items, durationMinutes: 25 }))).toEqual({ dateKey: TUE, startTime: '08:00' });
  });

  it('counts events, task blocks, habit blocks and external events as busy', () => {
    for (const kind of ['event', 'task', 'habit', 'external'] as const) {
      expect(findNextFreeSlot(query({ items: [occurrence('busy', kind, '07:00', 60)] }))).toEqual({ dateKey: TUE, startTime: '08:00' });
    }
  });

  it('ignores note reminders and all-day items', () => {
    const items = [occurrence('note', 'note', '07:00', 15), allDay('all-day'), allDay('all-day-external', 'external')];
    expect(findNextFreeSlot(query({ items }))).toEqual({ dateKey: TUE, startTime: '07:00' });
  });

  it('ignores items on other days', () => {
    const items = [occurrence('mon', 'event', '07:00', 60, MON), occurrence('wed', 'event', '07:00', 60, WED)];
    expect(findNextFreeSlot(query({ items }))).toEqual({ dateKey: TUE, startTime: '07:00' });
  });

  it('treats an overnight item from the previous day as busy early in the morning', () => {
    const workingHours = { start: '00:00', end: '22:00' };
    const items = [occurrence('overnight', 'event', '22:00', 9 * 60 + 15, MON)];
    expect(findNextFreeSlot(query({ items, workingHours }))).toEqual({ dateKey: TUE, startTime: '07:15' });
    expect(findNextFreeSlot(query({ items }))).toEqual({ dateKey: TUE, startTime: '07:15' });
  });

  it('accepts a slot ending exactly at the working-hours end but not one minute over', () => {
    const items = [occurrence('day', 'event', '07:00', 14 * 60)];
    expect(findNextFreeSlot(query({ items, durationMinutes: 60 }))).toEqual({ dateKey: TUE, startTime: '21:00' });
    expect(findNextFreeSlot(query({ items, durationMinutes: 61 }))).toBeNull();
  });

  it('returns null when the day has no gap long enough', () => {
    const items = [occurrence('a', 'event', '07:00', 300), occurrence('b', 'task', '12:20', 600)];
    expect(findNextFreeSlot(query({ items, durationMinutes: 25 }))).toBeNull();
    expect(findNextFreeSlot(query({ items, durationMinutes: 20 }))).toEqual({ dateKey: TUE, startTime: '12:00' });
  });

  it('rounds a working-hours start that is not on a 5-minute mark up to the next mark', () => {
    expect(findNextFreeSlot(query({ workingHours: { start: '07:03', end: '22:00' } }))).toEqual({ dateKey: TUE, startTime: '07:05' });
  });

  it('accepts working-hours times with seconds', () => {
    expect(findNextFreeSlot(query({ workingHours: { start: '08:30:00', end: '22:00:00' } }))).toEqual({ dateKey: TUE, startTime: '08:30' });
  });

  it('returns null for invalid working hours or durations', () => {
    expect(findNextFreeSlot(query({ workingHours: { start: '10:00', end: '10:00' } }))).toBeNull();
    expect(findNextFreeSlot(query({ workingHours: { start: '12:00', end: '09:00' } }))).toBeNull();
    expect(findNextFreeSlot(query({ durationMinutes: 0 }))).toBeNull();
    expect(findNextFreeSlot(query({ durationMinutes: -5 }))).toBeNull();
    expect(findNextFreeSlot(query({ durationMinutes: Number.NaN }))).toBeNull();
  });

  it('handles a 5-minute block', () => {
    const items = [occurrence('a', 'event', '07:00', 5), occurrence('b', 'event', '07:10', 5)];
    expect(findNextFreeSlot(query({ items, durationMinutes: 5 }))).toEqual({ dateKey: TUE, startTime: '07:05' });
  });

  it('places a 1440-minute block only when working hours span the whole day', () => {
    expect(findNextFreeSlot(query({ durationMinutes: 1440 }))).toBeNull();
    expect(findNextFreeSlot(query({ durationMinutes: 1440, workingHours: { start: '00:00', end: '24:00' } }))).toEqual({ dateKey: TUE, startTime: '00:00' });
    const items = [occurrence('note', 'note', '12:00', 15), allDay('all-day')];
    expect(findNextFreeSlot(query({ durationMinutes: 1440, items, workingHours: { start: '00:00', end: '24:00' } }))).toEqual({ dateKey: TUE, startTime: '00:00' });
    const busy = [occurrence('a', 'task', '23:55', 5)];
    expect(findNextFreeSlot(query({ durationMinutes: 1440, items: busy, workingHours: { start: '00:00', end: '24:00' } }))).toBeNull();
  });

  it('leaves out the block being moved, by occurrence key or by source id', () => {
    const items = [occurrence('self', 'task', '07:00', 60), occurrence('event', 'event', '08:00', 30)];
    expect(findNextFreeSlot(query({ items }))).toEqual({ dateKey: TUE, startTime: '08:30' });
    expect(findNextFreeSlot(query({ items, excludeKey: 'self' }))).toEqual({ dateKey: TUE, startTime: '07:00' });
    expect(findNextFreeSlot(query({ items, excludeSourceId: 'source-self' }))).toEqual({ dateKey: TUE, startTime: '07:00' });
  });

  it('counts extra busy intervals, including ones running past midnight from the previous day', () => {
    const extraBusy = [{ dateKey: TUE, startTime: '07:00', durationMinutes: 45 }, { dateKey: TUE, startTime: '07:45', durationMinutes: 30 }];
    expect(findNextFreeSlot(query({ extraBusy }))).toEqual({ dateKey: TUE, startTime: '08:15' });
    const overnight = [{ dateKey: MON, startTime: '23:00', durationMinutes: 9 * 60 }];
    expect(findNextFreeSlot(query({ extraBusy: overnight }))).toEqual({ dateKey: TUE, startTime: '08:00' });
  });

  describe('past cut-off', () => {
    it('starts today at now rounded up to the next 5-minute mark', () => {
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T10:02:00Z') }))).toEqual({ dateKey: TUE, startTime: '10:05' });
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T10:05:00Z') }))).toEqual({ dateKey: TUE, startTime: '10:05' });
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T10:05:01Z') }))).toEqual({ dateKey: TUE, startTime: '10:10' });
    });

    it('uses the working-hours start when now is before it', () => {
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T05:12:00Z') }))).toEqual({ dateKey: TUE, startTime: '07:00' });
    });

    it('still skips busy items after now', () => {
      const items = [occurrence('event', 'event', '10:00', 60)];
      expect(findNextFreeSlot(query({ items, now: new Date('2026-08-25T10:02:00Z') }))).toEqual({ dateKey: TUE, startTime: '11:00' });
    });

    it('returns null today once too little working time is left', () => {
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T21:31:00Z') }))).toBeNull();
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T21:30:00Z') }))).toEqual({ dateKey: TUE, startTime: '21:30' });
      expect(findNextFreeSlot(query({ now: new Date('2026-08-25T23:00:00Z') }))).toBeNull();
    });

    it('returns null for a date fully in the past', () => {
      expect(findNextFreeSlot(query({ now: new Date('2026-08-26T00:01:00Z') }))).toBeNull();
    });

    it('decides today and the current time in the given time zone', () => {
      // 03:30 UTC on Wednesday is 23:30 on Tuesday in New York (EDT, UTC-4).
      const now = new Date('2026-08-26T03:30:00Z');
      const workingHours = { start: '00:00', end: '24:00' };
      expect(findNextFreeSlot(query({ now, workingHours, timeZone: 'America/New_York', dateKey: TUE }))).toEqual({ dateKey: TUE, startTime: '23:30' });
      expect(findNextFreeSlot(query({ now, workingHours, timeZone: 'America/New_York', dateKey: WED }))).toEqual({ dateKey: WED, startTime: '00:00' });
      expect(findNextFreeSlot(query({ now, workingHours, timeZone: 'UTC', dateKey: TUE }))).toBeNull();
      expect(findNextFreeSlot(query({ now, workingHours, timeZone: 'UTC', dateKey: WED }))).toEqual({ dateKey: WED, startTime: '03:30' });
    });
  });
});

describe('findTomorrowSlot', () => {
  it('keeps the same clock time on the next day when it is free', () => {
    const items = [occurrence('wed-early', 'event', '07:00', 60, WED)];
    expect(findTomorrowSlot(tomorrowQuery({ items, preferredStartTime: '14:20' }))).toEqual({ dateKey: WED, startTime: '14:20' });
  });

  it('keeps the clock time even when it is not on a 5-minute mark', () => {
    expect(findTomorrowSlot(tomorrowQuery({ preferredStartTime: '14:23' }))).toEqual({ dateKey: WED, startTime: '14:23' });
  });

  it('falls back to the earliest free slot tomorrow when the same time is taken', () => {
    const items = [occurrence('wed-early', 'event', '07:00', 60, WED), occurrence('wed-afternoon', 'external', '14:00', 60, WED)];
    expect(findTomorrowSlot(tomorrowQuery({ items, preferredStartTime: '14:20' }))).toEqual({ dateKey: WED, startTime: '08:00' });
  });

  it('falls back when the same time would run outside working hours', () => {
    expect(findTomorrowSlot(tomorrowQuery({ preferredStartTime: '21:45' }))).toEqual({ dateKey: WED, startTime: '07:00' });
    expect(findTomorrowSlot(tomorrowQuery({ preferredStartTime: '06:00' }))).toEqual({ dateKey: WED, startTime: '07:00' });
  });

  it('only looks at the next day, ignoring busy items today', () => {
    const items = [occurrence('tue', 'event', '14:00', 60, TUE)];
    expect(findTomorrowSlot(tomorrowQuery({ items, preferredStartTime: '14:00' }))).toEqual({ dateKey: WED, startTime: '14:00' });
  });

  it('leaves out the block itself and counts extra busy intervals', () => {
    const items = [occurrence('self', 'habit', '14:00', 30, WED)];
    expect(findTomorrowSlot(tomorrowQuery({ items, preferredStartTime: '14:00' }))).toEqual({ dateKey: WED, startTime: '07:00' });
    expect(findTomorrowSlot(tomorrowQuery({ items, excludeSourceId: 'source-self', preferredStartTime: '14:00' }))).toEqual({ dateKey: WED, startTime: '14:00' });
    const extraBusy = [{ dateKey: WED, startTime: '13:45', durationMinutes: 30 }];
    expect(findTomorrowSlot(tomorrowQuery({ extraBusy, preferredStartTime: '14:00' }))).toEqual({ dateKey: WED, startTime: '07:00' });
  });

  it('applies the past cut-off when tomorrow is already today', () => {
    // The block sits on Tuesday but it is now Wednesday 15:02, so Wednesday 14:00 is in the past.
    const now = new Date('2026-08-26T15:02:00Z');
    expect(findTomorrowSlot(tomorrowQuery({ now, preferredStartTime: '14:00' }))).toEqual({ dateKey: WED, startTime: '15:05' });
    expect(findTomorrowSlot(tomorrowQuery({ now, preferredStartTime: '16:00' }))).toEqual({ dateKey: WED, startTime: '16:00' });
  });

  it('returns null when tomorrow has no free slot', () => {
    const items = [occurrence('wed', 'event', '07:00', 15 * 60, WED)];
    expect(findTomorrowSlot(tomorrowQuery({ items, preferredStartTime: '09:00' }))).toBeNull();
    expect(findTomorrowSlot(tomorrowQuery({ now: new Date('2026-08-27T00:00:00Z'), preferredStartTime: '09:00' }))).toBeNull();
  });
});
