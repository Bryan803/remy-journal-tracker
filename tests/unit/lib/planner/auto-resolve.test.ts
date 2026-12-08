import { describe, expect, it } from 'vitest';
import { PLANNER_PRIVATE_BUSY_LABEL, planPlannerAutoResolve, type AutoResolvePlanInput } from '@/lib/planner/auto-resolve';
import { DEFAULT_PLANNER_WORKING_HOURS } from '@/lib/planner/free-slots';
import { endDateForDuration } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

const MON = '2026-08-24';
const TUE = '2026-08-25';
const SUN = '2026-08-30';
/** Tuesday 09:58 UTC: Monday is past, Tuesday is today. */
const NOW = new Date('2026-08-25T09:58:00Z');

function occurrence(key: string, kind: PlannerOccurrenceKind, startTime: string, durationMinutes: number, dateKey = TUE): PlannerOccurrence {
  return {
    id: key, occurrenceKey: key, sourceId: `source-${key}`, kind, title: `Title ${key}`,
    dateKey, endDateKey: endDateForDuration(dateKey, startTime, durationMinutes), isAllDay: false,
    startTime, durationMinutes, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

function plan(occurrences: PlannerOccurrence[], overrides: Partial<AutoResolvePlanInput> = {}) {
  return planPlannerAutoResolve({
    occurrences, pinnedKeys: new Set(), now: NOW, timeZone: 'UTC',
    workingHours: DEFAULT_PLANNER_WORKING_HOURS, rangeStart: MON, rangeEnd: SUN, ...overrides,
  });
}

const moves = (result: ReturnType<typeof plan>) => result.moves.map((move) => [move.occurrence.occurrenceKey, move.to.startTime]);

describe('planPlannerAutoResolve', () => {
  it('moves a task or habit clashing with an event to the next free slot that day, naming the event', () => {
    const result = plan([occurrence('event', 'event', '11:00', 60), occurrence('task', 'task', '11:30', 30)]);
    expect(moves(result)).toEqual([['task', '10:00']]);
    expect(result.moves[0].to.dateKey).toBe(TUE);
    expect(result.moves[0].because).toEqual(['Title event']);
    expect(result.stuck).toEqual([]);
  });

  it('treats external events as events and never moves events, externals, or notes', () => {
    const result = plan([
      occurrence('external', 'external', '12:00', 60), occurrence('habit', 'habit', '12:15', 30),
      occurrence('event', 'event', '14:00', 60), occurrence('event-2', 'event', '14:30', 60),
      occurrence('note', 'note', '16:00', 15), occurrence('task-on-note', 'task', '16:00', 30),
    ]);
    expect(moves(result)).toEqual([['habit', '10:00']]);
    expect(result.moves[0].because).toEqual(['Title external']);
  });

  it('leaves task-on-task and habit-on-task overlaps alone', () => {
    expect(plan([occurrence('a', 'task', '12:00', 60), occurrence('b', 'task', '12:30', 30), occurrence('c', 'habit', '12:15', 30)]).moves).toEqual([]);
  });

  it('never touches past days, items that already started today, or days outside the range', () => {
    const result = plan([
      occurrence('mon-event', 'event', '12:00', 60, MON), occurrence('mon-task', 'task', '12:00', 30, MON),
      occurrence('long-event', 'event', '09:00', 120), occurrence('started-task', 'task', '09:30', 30),
      occurrence('next-event', 'event', '12:00', 60, '2026-08-31'), occurrence('next-task', 'task', '12:00', 30, '2026-08-31'),
    ]);
    expect(result.moves).toEqual([]);
    expect(result.stuck).toEqual([]);
  });

  it('moves today only to a slot from now (rounded up to 5 minutes) and future days from working-hours start', () => {
    const result = plan([
      occurrence('event', 'event', '10:30', 60), occurrence('today', 'task', '10:30', 30),
      occurrence('wed-event', 'event', '08:00', 60, '2026-08-26'), occurrence('wed', 'habit', '08:30', 30, '2026-08-26'),
    ]);
    expect(result.moves.map((move) => [move.occurrence.occurrenceKey, move.to.dateKey, move.to.startTime])).toEqual([
      ['today', TUE, '10:00'], ['wed', '2026-08-26', '07:00'],
    ]);
  });

  it('processes in start order and counts blocks already moved as busy (their old spot is free)', () => {
    const result = plan([
      occurrence('event', 'event', '10:00', 120),
      occurrence('second', 'habit', '10:30', 60),
      occurrence('first', 'task', '10:00', 60),
    ], { now: new Date('2026-08-25T07:00:00Z') });
    expect(moves(result)).toEqual([['first', '07:00'], ['second', '08:00']]);
  });

  it('frees the old spot of a moved block for a later block', () => {
    const result = plan([
      occurrence('event', 'event', '10:30', 90),
      occurrence('first', 'task', '10:00', 60),
      occurrence('second', 'habit', '11:00', 30),
    ], { now: new Date('2026-08-25T10:00:00Z') });
    expect(moves(result)).toEqual([['first', '12:00'], ['second', '10:00']]);
  });

  it('reports a block with no free time left that day and never moves it to another day', () => {
    const result = plan([occurrence('wall', 'event', '10:00', 720), occurrence('task', 'task', '12:00', 30)]);
    expect(result.moves).toEqual([]);
    expect(result.stuck).toHaveLength(1);
    expect(result.stuck[0].occurrence.occurrenceKey).toBe('task');
    expect(result.stuck[0].because).toEqual(['Title wall']);
  });

  it('keeps a stuck block busy for later blocks', () => {
    const result = plan([
      occurrence('wall', 'event', '10:00', 600), occurrence('stuck', 'task', '10:30', 690),
      occurrence('later', 'habit', '20:30', 60), occurrence('late-event', 'event', '20:30', 30),
    ]);
    expect(result.stuck.map((item) => item.occurrence.occurrenceKey)).toEqual(['stuck', 'later']);
  });

  it('skips pinned occurrences but keeps them busy', () => {
    // Without the pinned block busy, 12:30 would be the first free half hour.
    const result = plan([
      occurrence('wall', 'event', '10:00', 120), occurrence('event', 'event', '12:00', 30), occurrence('pinned', 'task', '12:00', 60),
      occurrence('event-2', 'event', '13:00', 30), occurrence('clash', 'habit', '13:00', 30),
    ], { pinnedKeys: new Set(['pinned']) });
    expect(moves(result)).toEqual([['clash', '13:30']]);
    expect(result.stuck).toEqual([]);
  });

  it('is idempotent: applying the plan and planning again moves nothing', () => {
    const items = [occurrence('event', 'event', '11:00', 60), occurrence('task', 'task', '11:30', 30), occurrence('habit', 'habit', '11:00', 45)];
    const first = plan(items);
    const moved = new Map(first.moves.map((move) => [move.occurrence.occurrenceKey, move.to.startTime]));
    const applied = items.map((item) => moved.has(item.occurrenceKey) ? { ...item, startTime: moved.get(item.occurrenceKey)! } : item);
    expect(first.moves).toHaveLength(2);
    expect(plan(applied)).toEqual({ moves: [], stuck: [] });
  });

  it('never moves a done block but keeps it busy', () => {
    // Without the done block busy at 10:00, the clashing habit would go to 10:00.
    const result = plan([
      occurrence('event', 'event', '11:00', 60), occurrence('done', 'task', '11:00', 30), occurrence('clash', 'habit', '11:30', 30),
      occurrence('done-elsewhere', 'task', '10:00', 30),
    ], { doneKeys: new Set(['done', 'done-elsewhere']) });
    expect(moves(result)).toEqual([['clash', '10:30']]);
    expect(result.stuck).toEqual([]);
  });

  it('treats private (privacy-locked) events as busy-only: they block slots and trigger moves, named only as Busy', () => {
    const secret = { ...occurrence('secret', 'event', '10:00', 60), title: 'Therapy' };
    const result = plan([
      secret, occurrence('event', 'event', '12:00', 60), occurrence('task', 'task', '12:00', 30),
      occurrence('on-secret', 'habit', '10:30', 30, '2026-08-26'), { ...occurrence('secret-wed', 'event', '10:00', 60, '2026-08-26'), title: 'Doctor' },
    ], { privateKeys: new Set(['secret', 'secret-wed']) });
    expect(moves(result)).toEqual([['task', '11:00'], ['on-secret', '07:00']]);
    expect(result.moves[1].because).toEqual([PLANNER_PRIVATE_BUSY_LABEL]);
    expect(JSON.stringify(result)).not.toMatch(/Doctor|Therapy/);
  });

  it('never moves a private (privacy-locked) block but keeps it busy', () => {
    const result = plan([
      occurrence('event', 'event', '12:00', 60), occurrence('private-habit', 'habit', '12:00', 30),
      occurrence('wall', 'event', '07:00', 180), occurrence('private-busy', 'habit', '10:00', 60), occurrence('task', 'task', '12:30', 30),
    ], { privateKeys: new Set(['private-habit', 'private-busy']), now: new Date('2026-08-25T06:00:00Z') });
    expect(moves(result)).toEqual([['task', '11:00']]);
  });

  it('numbers moves and stuck blocks in processing order', () => {
    const result = plan([
      occurrence('wall', 'event', '10:00', 720), occurrence('stuck', 'task', '12:00', 30),
      occurrence('event', 'event', '12:00', 60, '2026-08-26'), occurrence('moved', 'task', '12:00', 30, '2026-08-26'),
    ]);
    expect(result.stuck.map((item) => [item.occurrence.occurrenceKey, item.order])).toEqual([['stuck', 0]]);
    expect(result.moves.map((item) => [item.occurrence.occurrenceKey, item.order])).toEqual([['moved', 1]]);
  });

  it('ignores all-day events', () => {
    const allDay = { ...occurrence('holiday', 'event', '00:00', 60), isAllDay: true, startTime: null, durationMinutes: null };
    expect(plan([allDay, occurrence('task', 'task', '12:00', 30)]).moves).toEqual([]);
  });
});
