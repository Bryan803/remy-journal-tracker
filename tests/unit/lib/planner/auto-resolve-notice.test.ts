import { describe, expect, it } from 'vitest';
import { autoMoveClearedEvent, joinTitles, mergeAutoNotice, unmovedClashLabel, type PlannerAutoMove, type PlannerAutoNotice } from '@/lib/planner/auto-resolve-notice';
import type { PlannerBlockException, PlannerOccurrence } from '@/types/planner';

const DAY = '2026-08-24';
const item = (kind: PlannerOccurrence['kind'], id: string, startTime: string, durationMinutes: number, conflictsWith: string[] = [], dateKey = DAY): PlannerOccurrence => ({
  id: `${id}:${dateKey}`, occurrenceKey: `${kind}:${id}:${dateKey}`, kind, sourceId: id, title: id, dateKey, endDateKey: dateKey, isAllDay: false,
  startTime, durationMinutes, colorToken: 'blue', calendarId: null, reminderOffsets: [], conflictsWith,
});
const move = (id: string, from: string, to: string, durationMinutes = 30): PlannerAutoMove => ({
  blockId: id, originalDate: DAY, occurrenceKey: `habit:${id}:${DAY}`, title: id, kind: 'habit', from: { dateKey: DAY, startTime: from },
  to: { dateKey: DAY, startTime: to }, because: ['Team sync'], previous: null, durationMinutes,
});

describe('joinTitles', () => {
  it('joins one, two and more titles', () => {
    expect(joinTitles([])).toBe('');
    expect(joinTitles(['A'])).toBe('A');
    expect(joinTitles(['A', 'B'])).toBe('A and B');
    expect(joinTitles(['A', 'B', 'C'])).toBe('A, B and C');
  });
});

describe('mergeAutoNotice', () => {
  it('keeps earlier moves, replaces a block moved again, and takes the new stuck list and error', () => {
    const current: PlannerAutoNotice = { moves: [move('a', '09:00', '10:00'), move('b', '09:30', '10:30')], stuck: [], error: { label: 'x', partial: false } };
    const next: PlannerAutoNotice = { moves: [move('b', '10:30', '11:00')], stuck: [], error: null };
    const merged = mergeAutoNotice(current, next);
    expect(merged.moves.map((entry) => `${entry.title}@${entry.to.startTime}`)).toEqual(['a@10:00', 'b@11:00']);
    expect(merged.error).toBeNull();
  });
});

describe('autoMoveClearedEvent', () => {
  it('is true only when the block’s old place overlapped the event', () => {
    const event = item('event', 'sync', '08:00', 120);
    expect(autoMoveClearedEvent(move('a', '09:30', '10:00'), event)).toBe(true);
    expect(autoMoveClearedEvent(move('a', '07:30', '10:00', 30), event)).toBe(false);
    expect(autoMoveClearedEvent(move('a', '10:00', '11:00'), event)).toBe(false);
    expect(autoMoveClearedEvent(move('a', '09:30', '10:00'), item('event', 'sync', '08:00', 120, [], '2026-08-25'))).toBe(false);
  });
});

describe('unmovedClashLabel', () => {
  const event = item('event', 'sync', '08:00', 120);
  const pin = (id: string): PlannerBlockException => ({ id: 'x', user_id: 'u', block_id: id, original_date: DAY, is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true, created_at: '', updated_at: '' });

  it('names the one block left clashing with an event, skipping moved, pinned, past and block-only clashes', () => {
    const items = [
      event,
      item('habit', 'Read', '09:00', 30, [event.occurrenceKey]),
      item('habit', 'Moved', '09:00', 30, [event.occurrenceKey]),
      item('habit', 'Pinned', '09:00', 30, [event.occurrenceKey]),
      item('task', 'Past', '09:00', 30, [event.occurrenceKey], '2026-08-23'),
      item('task', 'BlockOnly', '15:00', 30, ['habit:Other:2026-08-24']),
    ];
    expect(unmovedClashLabel(items, [pin('Pinned')], DAY, new Set(['habit:Moved:2026-08-24']))).toBe('Read');
  });

  it('counts several and falls back when none are known', () => {
    const items = [event, item('habit', 'A', '09:00', 30, [event.occurrenceKey]), item('task', 'B', '09:00', 30, [event.occurrenceKey])];
    expect(unmovedClashLabel(items, [], DAY, new Set())).toBe('2 items');
    expect(unmovedClashLabel([event], [], DAY, new Set())).toBe('your tasks and habits');
  });
});
