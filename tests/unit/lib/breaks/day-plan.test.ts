import { describe, expect, it } from 'vitest';
import { MAX_BREAK_DAYS, planMarkDay, planUnmarkDay } from '@/lib/breaks';
import { addCalendarDays } from '@/lib/calendar-date';

const brk = (id: string, start_date: string, end_date: string, label: string | null = null) => ({ id, start_date, end_date, label });

describe('planMarkDay', () => {
  it('creates an unlabelled 1-day break when neither neighbour is on break', () => {
    const plan = planMarkDay([brk('far', '2026-11-01', '2026-11-05')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'insert', values: { start_date: '2026-11-17', end_date: '2026-11-17', label: null }, checkOverlap: true }]);
    expect(plan.changed).toBe(true);
    expect(plan.summary).toBe('Break now Nov 17');
  });

  it('extends the break that ends the day before', () => {
    const plan = planMarkDay([brk('a', '2026-11-14', '2026-11-16', 'Trip')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'update', id: 'a', values: { start_date: '2026-11-14', end_date: '2026-11-17', label: 'Trip' }, checkOverlap: true, ignoreIds: [] }]);
    expect(plan.summary).toBe('Break now Nov 14 – Nov 17');
  });

  it('extends the break that starts the day after', () => {
    const plan = planMarkDay([brk('b', '2026-11-18', '2026-11-20')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'update', id: 'b', values: { start_date: '2026-11-17', end_date: '2026-11-20', label: null }, checkOverlap: true, ignoreIds: [] }]);
    expect(plan.summary).toBe('Break now Nov 17 – Nov 20');
  });

  it('merges both neighbours: update A to B.end (skipping overlap against B), then delete B, keeping A label', () => {
    const plan = planMarkDay([brk('a', '2026-11-14', '2026-11-16', 'Trip'), brk('b', '2026-11-18', '2026-11-20', 'Beach')], '2026-11-17');
    expect(plan.ops).toEqual([
      { type: 'update', id: 'a', values: { start_date: '2026-11-14', end_date: '2026-11-20', label: 'Trip' }, checkOverlap: true, ignoreIds: ['b'] },
      { type: 'delete', id: 'b' },
    ]);
    expect(plan.summary).toBe('Break now Nov 14 – Nov 20');
  });

  it('merge uses B label when A has none', () => {
    const plan = planMarkDay([brk('a', '2026-11-14', '2026-11-16'), brk('b', '2026-11-18', '2026-11-20', 'Beach')], '2026-11-17');
    expect(plan.ops[0]).toMatchObject({ type: 'update', id: 'a', values: { label: 'Beach' } });
  });

  it('creates a separate 1-day break when extending would exceed the max length', () => {
    const day = '2026-11-17';
    const fullStart = addCalendarDays(day, -MAX_BREAK_DAYS);
    const plan = planMarkDay([brk('a', fullStart, addCalendarDays(day, -1))], day);
    expect(plan.ops).toEqual([{ type: 'insert', values: { start_date: day, end_date: day, label: null }, checkOverlap: true }]);
    expect(plan.summary).toMatch(/^Break now Nov 17/);
  });

  it('creates a separate 1-day break when extending the next break would exceed the max length', () => {
    const day = '2026-11-17';
    const plan = planMarkDay([brk('b', addCalendarDays(day, 1), addCalendarDays(day, MAX_BREAK_DAYS))], day);
    expect(plan.ops).toEqual([{ type: 'insert', values: { start_date: day, end_date: day, label: null }, checkOverlap: true }]);
  });

  it('creates a separate 1-day break when the merged range would exceed the max length', () => {
    const day = '2026-11-17';
    const plan = planMarkDay([brk('a', addCalendarDays(day, -200), addCalendarDays(day, -1)), brk('b', addCalendarDays(day, 1), addCalendarDays(day, 200))], day);
    expect(plan.ops).toEqual([{ type: 'insert', values: { start_date: day, end_date: day, label: null }, checkOverlap: true }]);
  });

  it('allows a merge that lands exactly on the max length', () => {
    const day = '2026-11-17';
    // 182 + 1 + 183 = 366 days
    const plan = planMarkDay([brk('a', addCalendarDays(day, -182), addCalendarDays(day, -1)), brk('b', addCalendarDays(day, 1), addCalendarDays(day, 183))], day);
    expect(plan.ops.map((op) => op.type)).toEqual(['update', 'delete']);
  });

  it('is a no-op when the day is already on break', () => {
    const plan = planMarkDay([brk('a', '2026-11-14', '2026-11-20')], '2026-11-17');
    expect(plan.ops).toEqual([]);
    expect(plan.changed).toBe(false);
    expect(plan.summary).toBe('Nov 17 is already a break day');
  });
});

describe('planUnmarkDay', () => {
  it('deletes a 1-day break', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-17', '2026-11-17')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'delete', id: 'x' }]);
    expect(plan.changed).toBe(true);
    expect(plan.summary).toBe('Nov 17 is no longer a break day');
  });

  it('trims the first day', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-17', '2026-11-20', 'Trip')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'update', id: 'x', values: { start_date: '2026-11-18', end_date: '2026-11-20', label: 'Trip' }, checkOverlap: false, ignoreIds: [] }]);
    expect(plan.summary).toBe('Break now Nov 18 – Nov 20');
  });

  it('trims the last day', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-14', '2026-11-17')], '2026-11-17');
    expect(plan.ops).toEqual([{ type: 'update', id: 'x', values: { start_date: '2026-11-14', end_date: '2026-11-16', label: null }, checkOverlap: false, ignoreIds: [] }]);
    expect(plan.summary).toBe('Break now Nov 14 – Nov 16');
  });

  it('splits a middle day: shorten X first, then insert the tail with X label', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-14', '2026-11-20', 'Trip')], '2026-11-16');
    expect(plan.ops).toEqual([
      { type: 'update', id: 'x', values: { start_date: '2026-11-14', end_date: '2026-11-15', label: 'Trip' }, checkOverlap: false, ignoreIds: [] },
      { type: 'insert', values: { start_date: '2026-11-17', end_date: '2026-11-20', label: 'Trip' }, checkOverlap: false },
    ]);
    expect(plan.summary).toBe('Break now Nov 14 – Nov 15 and Nov 17 – Nov 20');
  });

  it('describes single-day pieces of a split without a range', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-14', '2026-11-16')], '2026-11-15');
    expect(plan.summary).toBe('Break now Nov 14 and Nov 16');
  });

  it('is a no-op when the day is not on break', () => {
    const plan = planUnmarkDay([brk('x', '2026-11-14', '2026-11-16')], '2026-11-17');
    expect(plan.ops).toEqual([]);
    expect(plan.changed).toBe(false);
    expect(plan.summary).toBe('Nov 17 is not a break day');
  });
});

describe('day plan input', () => {
  it('rejects an invalid date key', () => {
    expect(() => planMarkDay([], '2026-02-31')).toThrow(/valid/i);
    expect(() => planUnmarkDay([], 'soon')).toThrow(/valid/i);
  });
});
