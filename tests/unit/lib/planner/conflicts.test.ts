import { describe, expect, it } from 'vitest';
import { findDraftConflicts, findPlannerConflicts } from '@/lib/planner/conflicts';
import { endDateForDuration } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

const TUE = '2026-08-25';
const WED = '2026-08-26';

function occurrence(key: string, kind: PlannerOccurrenceKind, startTime: string, durationMinutes: number, dateKey = TUE): PlannerOccurrence {
  return {
    id: key, occurrenceKey: key, sourceId: `source-${key}`, kind, title: key,
    dateKey, endDateKey: durationMinutes > 0 ? endDateForDuration(dateKey, startTime, durationMinutes) : dateKey, isAllDay: false,
    startTime, durationMinutes, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

function allDay(key: string, kind: PlannerOccurrenceKind = 'event'): PlannerOccurrence {
  return { ...occurrence(key, kind, '00:00', 60), isAllDay: true, startTime: null, durationMinutes: null };
}

describe('findPlannerConflicts', () => {
  it('flags an event and the task it overlaps, each listing the other', () => {
    const conflicts = findPlannerConflicts([occurrence('event', 'event', '08:00', 60), occurrence('task', 'task', '08:30', 60)]);
    expect(conflicts.get('event')).toEqual(['task']);
    expect(conflicts.get('task')).toEqual(['event']);
  });

  it('flags event-on-event and external-on-block overlaps', () => {
    const conflicts = findPlannerConflicts([
      occurrence('a', 'event', '08:00', 60), occurrence('b', 'event', '08:30', 60),
      occurrence('google', 'external', '14:00', 60), occurrence('habit', 'habit', '14:30', 30),
    ]);
    expect(conflicts.get('a')).toEqual(['b']);
    expect(conflicts.get('b')).toEqual(['a']);
    expect(conflicts.get('google')).toEqual(['habit']);
    expect(conflicts.get('habit')).toEqual(['google']);
  });

  it('does not flag task-on-task, task-on-habit or habit-on-habit overlaps', () => {
    const conflicts = findPlannerConflicts([
      occurrence('task-1', 'task', '08:00', 60), occurrence('task-2', 'task', '08:15', 60),
      occurrence('habit-1', 'habit', '08:30', 60), occurrence('habit-2', 'habit', '08:45', 60),
    ]);
    expect(conflicts.size).toBe(0);
  });

  it('never flags note reminders or all-day items', () => {
    const conflicts = findPlannerConflicts([
      occurrence('event', 'event', '08:00', 60), occurrence('note', 'note', '08:15', 15),
      allDay('all-day-event'), allDay('all-day-external', 'external'), occurrence('task', 'task', '12:00', 60),
    ]);
    expect(conflicts.size).toBe(0);
  });

  it('treats touching items and zero-duration items as not overlapping', () => {
    const conflicts = findPlannerConflicts([
      occurrence('a', 'event', '08:00', 60), occurrence('b', 'event', '09:00', 60),
      occurrence('zero', 'task', '08:30', 0), occurrence('zero-event', 'event', '09:30', 0),
    ]);
    expect(conflicts.size).toBe(0);
  });

  it('detects clashes across midnight', () => {
    const conflicts = findPlannerConflicts([occurrence('late-event', 'event', '23:30', 60, TUE), occurrence('early-task', 'task', '00:15', 30, WED)]);
    expect(conflicts.get('late-event')).toEqual(['early-task']);
    expect(conflicts.get('early-task')).toEqual(['late-event']);
  });

  it('ignores items on the same clock time on different days', () => {
    const conflicts = findPlannerConflicts([occurrence('tue', 'event', '08:00', 60, TUE), occurrence('wed', 'event', '08:00', 60, WED)]);
    expect(conflicts.size).toBe(0);
  });

  it('lists every clashing key in start order and leaves non-event pairs out', () => {
    const conflicts = findPlannerConflicts([
      occurrence('event-f', 'event', '09:30', 60), occurrence('habit', 'habit', '09:00', 30),
      occurrence('event-e', 'event', '08:00', 120), occurrence('task', 'task', '08:30', 60),
      occurrence('later-task', 'task', '13:00', 60),
    ]);
    expect(conflicts.get('event-e')).toEqual(['task', 'habit', 'event-f']);
    expect(conflicts.get('task')).toEqual(['event-e']);
    expect(conflicts.get('habit')).toEqual(['event-e']);
    expect(conflicts.get('event-f')).toEqual(['event-e']);
    expect(conflicts.has('later-task')).toBe(false);
  });
});

describe('findDraftConflicts', () => {
  const items = [
    occurrence('event', 'event', '08:30', 60), occurrence('task', 'task', '08:15', 60),
    occurrence('habit', 'habit', '08:45', 30), occurrence('note', 'note', '08:00', 15),
    allDay('all-day'), occurrence('later', 'event', '09:00', 60),
  ];

  it('returns only events for a draft task or habit block', () => {
    expect(findDraftConflicts({ kind: 'task', dateKey: TUE, startTime: '08:00', durationMinutes: 60 }, items).map((item) => item.occurrenceKey)).toEqual(['event']);
    expect(findDraftConflicts({ kind: 'habit', dateKey: TUE, startTime: '08:00', durationMinutes: 60 }, items).map((item) => item.occurrenceKey)).toEqual(['event']);
  });

  it('returns every timed non-note item for a draft event, in start order', () => {
    expect(findDraftConflicts({ kind: 'event', dateKey: TUE, startTime: '08:00', durationMinutes: 60 }, items).map((item) => item.occurrenceKey)).toEqual(['task', 'event', 'habit']);
  });

  it('excludes the item being edited by occurrence key or source id', () => {
    const draft = { kind: 'event' as const, dateKey: TUE, startTime: '08:00', durationMinutes: 90 };
    expect(findDraftConflicts({ ...draft, excludeKey: 'event' }, items).map((item) => item.occurrenceKey)).toEqual(['task', 'habit', 'later']);
    expect(findDraftConflicts({ ...draft, excludeSourceId: 'source-task' }, items).map((item) => item.occurrenceKey)).toEqual(['event', 'habit', 'later']);
  });

  it('never reports conflicts for all-day, zero-length or note drafts', () => {
    expect(findDraftConflicts({ kind: 'event', dateKey: TUE, startTime: '08:00', durationMinutes: 60, isAllDay: true }, items)).toEqual([]);
    expect(findDraftConflicts({ kind: 'event', dateKey: TUE, startTime: '08:30', durationMinutes: 0 }, items)).toEqual([]);
    expect(findDraftConflicts({ kind: 'note', dateKey: TUE, startTime: '08:30', durationMinutes: 15 }, items)).toEqual([]);
  });

  it('detects a draft that crosses midnight into the next day', () => {
    const wednesday = [occurrence('wed-task', 'task', '00:15', 30, WED)];
    expect(findDraftConflicts({ kind: 'event', dateKey: TUE, startTime: '23:30', durationMinutes: 60 }, wednesday).map((item) => item.occurrenceKey)).toEqual(['wed-task']);
    expect(findDraftConflicts({ kind: 'event', dateKey: TUE, startTime: '23:30', durationMinutes: 45 }, wednesday)).toEqual([]);
  });

  it('accepts a start time with seconds', () => {
    expect(findDraftConflicts({ kind: 'task', dateKey: TUE, startTime: '08:00:00', durationMinutes: 60 }, items).map((item) => item.occurrenceKey)).toEqual(['event']);
  });
});
