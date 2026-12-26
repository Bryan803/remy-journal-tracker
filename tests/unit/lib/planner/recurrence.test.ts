import { describe, expect, it } from 'vitest';
import { expandPlannerRecurrence } from '@/lib/planner/recurrence';

describe('expandPlannerRecurrence', () => {
  it('keeps weekday work series on local date keys', () => {
    expect(expandPlannerRecurrence('2026-08-24', {
      frequency: 'WEEKLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'],
    }, '2026-08-24', '2026-08-30')).toEqual([
      '2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28',
    ]);
  });

  it('supports weekly intervals across calendar week boundaries', () => {
    expect(expandPlannerRecurrence('2026-08-26', {
      frequency: 'WEEKLY', interval: 2, byWeekday: ['MO', 'WE'],
    }, '2026-08-26', '2026-09-13')).toEqual(['2026-08-26', '2026-09-07', '2026-09-09']);
  });

  it('supports negative month days and last weekdays', () => {
    expect(expandPlannerRecurrence('2026-01-01', {
      frequency: 'MONTHLY', byMonthDay: [-1], count: 3,
    }, '2026-01-01', '2026-04-01')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(expandPlannerRecurrence('2026-01-01', {
      frequency: 'MONTHLY', byOrdinalWeekday: [{ weekday: 'FR', ordinal: -1 }], count: 2,
    }, '2026-01-01', '2026-03-01')).toEqual(['2026-01-30', '2026-02-27']);
  });

  it('skips invalid leap dates and respects until', () => {
    expect(expandPlannerRecurrence('2024-02-29', {
      frequency: 'YEARLY', until: '2030-12-31',
    }, '2024-01-01', '2031-12-31')).toEqual(['2024-02-29', '2028-02-29']);
  });

  it('applies count before clipping the visible range', () => {
    expect(expandPlannerRecurrence('2026-01-01', {
      frequency: 'DAILY', count: 3,
    }, '2026-01-03', '2026-01-10')).toEqual(['2026-01-03']);
  });

  it('supports set positions such as the last weekday of a month', () => {
    expect(expandPlannerRecurrence('2026-01-01', {
      frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [-1], count: 3,
    }, '2026-01-01', '2026-04-01')).toEqual(['2026-01-30', '2026-02-27', '2026-03-31']);
  });

  it('chooses set positions from the whole month or week, wherever the range ends', () => {
    const lastWeekday = { frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [-1] } as const;
    const monthly = { ...lastWeekday, byWeekday: [...lastWeekday.byWeekday], bySetPosition: [-1] };
    expect(expandPlannerRecurrence('2026-08-01', monthly, '2026-08-03', '2026-08-09')).toEqual([]);
    expect(expandPlannerRecurrence('2026-08-01', monthly, '2026-08-31', '2026-08-31')).toEqual(['2026-08-31']);
    expect(expandPlannerRecurrence('2026-08-03', {
      frequency: 'WEEKLY', byWeekday: ['MO', 'WE', 'FR'], bySetPosition: [-1],
    }, '2026-08-03', '2026-08-12')).toEqual(['2026-08-07']);
    expect(expandPlannerRecurrence('2026-01-01', {
      frequency: 'YEARLY', byMonth: [3, 9], byMonthDay: [1], bySetPosition: [-1],
    }, '2026-01-01', '2026-06-30')).toEqual([]);
  });

  it('chooses set positions from the whole first month when the series starts inside it', () => {
    // Weekdays of September 2026 start on the 1st, so the second one is the 2nd.
    expect(expandPlannerRecurrence('2026-09-02', {
      frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [2], count: 2,
    }, '2026-09-01', '2026-12-31')).toEqual(['2026-09-02', '2026-10-02']);
  });

  it('applies until after the set positions', () => {
    expect(expandPlannerRecurrence('2026-07-01', {
      frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [-1], until: '2026-08-14',
    }, '2026-07-01', '2026-09-30')).toEqual(['2026-07-31']);
  });
});
