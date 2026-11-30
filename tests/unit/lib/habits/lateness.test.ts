import { describe, expect, it } from 'vitest';
import { HABIT_LATENESS_LOOKBACK_DAYS, habitDaysLate, habitLatenessHistoryStart } from '@/lib/habits/lateness';
import type { Habit, HabitCompletion } from '@/types/database';

// 2026-08-26 is a Wednesday (2026-08-24 is a Monday).
const TODAY = '2026-08-26';

const habit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h', user_id: 'user', category_id: null, name: 'Read', description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T12:00:00Z', updated_at: '', ...overrides,
});
const done = (date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({
  id: `c-${date}`, habit_id: 'h', completed_date: date, completed: true, value: null,
  input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides,
});
const firstDay = (item: Habit) => item.created_at.slice(0, 10);
const late = (item: Habit, completions: HabitCompletion[], firstDayKey = firstDay(item)) =>
  habitDaysLate(item, completions, TODAY, 'UTC', firstDayKey);

describe('habitDaysLate', () => {
  it('daily habit missed 3 days → 3', () => {
    expect(late(habit(), [done('2026-08-22')])).toBe(3);
  });

  it('daily habit done yesterday → 0', () => {
    expect(late(habit(), [done('2026-08-25')])).toBe(0);
  });

  it('daily habit done today → 0 even after earlier misses', () => {
    expect(late(habit(), [done('2026-08-20'), done(TODAY)])).toBe(0);
  });

  it('uses the product done rule, not the raw completed flag', () => {
    const count = habit({ type: 'count', target_value: 5 });
    // Yesterday's entry is below target, so the run starts the day before.
    expect(late(count, [done('2026-08-23', { value: 5 }), done('2026-08-24', { value: 5 }), done('2026-08-25', { value: 2 })])).toBe(1);
  });

  it('ignores other habits’ completions', () => {
    expect(late(habit(), [done('2026-08-25', { habit_id: 'other' }), done('2026-08-22')])).toBe(3);
  });

  it('specific-days schedule skips off days', () => {
    // Mondays (1) and Fridays (5): done Fri 2026-08-21, missed Mon 2026-08-24; Sat/Sun/Tue are off days.
    const specific = habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 5] } });
    expect(late(specific, [done('2026-08-21')])).toBe(2);
    expect(late(specific, [done('2026-08-24')])).toBe(0);
  });

  it('weekly quota habit met via off-days → 0', () => {
    // Twice a week; last week met on Sat/Sun, this week already met Mon/Tue.
    const quota = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2026-08-10T12:00:00Z' });
    expect(late(quota, [done('2026-08-15'), done('2026-08-16'), done('2026-08-22'), done('2026-08-23'), done('2026-08-24'), done('2026-08-25')])).toBe(0);
  });

  // Weekly quota (no block days): day D is done once the week's done entries >= quota - (days after D through Sunday),
  // so a quota habit is late only once its week can no longer reach the quota.
  const thrice = habit({ schedule_type: 'times_per_week', schedule_config: { times: 3 }, created_at: '2026-08-03T12:00:00Z' });
  const quotaLate = (completions: HabitCompletion[], todayKey: string) => habitDaysLate(thrice, completions, todayKey, 'UTC', '2026-08-03');
  // Previous week (2026-08-17..23) met on Mon/Wed/Fri.
  const metLastWeek = [done('2026-08-17'), done('2026-08-19'), done('2026-08-21')];

  it('3x/week on plan Mon/Wed/Fri → 0 on Wed and Thu', () => {
    // Wed 2026-08-26 before logging (only Mon done), and Thu 2026-08-27 after logging Mon and Wed.
    expect(quotaLate([...metLastWeek, done('2026-08-24')], '2026-08-26')).toBe(0);
    expect(quotaLate([...metLastWeek, done('2026-08-24'), done('2026-08-26')], '2026-08-27')).toBe(0);
  });

  it('3x/week nothing by Friday → 1', () => {
    // Nothing logged Mon–Fri: Friday needed 1 (2 days left, quota 3) and had 0, so on Saturday it is 1 day late.
    expect(quotaLate(metLastWeek, '2026-08-29')).toBe(1);
    // On Friday itself the miss is today, which is not late yet.
    expect(quotaLate(metLastWeek, '2026-08-28')).toBe(0);
  });

  it('previous week ended at 2/3 → late since that week\'s last uncredited day', () => {
    // Week 2026-08-17..23 ended with 2 entries: Sun 2026-08-23 needed 3 and is the first miss; this week is still reachable.
    expect(quotaLate([done('2026-08-10'), done('2026-08-12'), done('2026-08-14'), done('2026-08-18'), done('2026-08-20')], TODAY)).toBe(3);
  });

  it('failed week then an entry on Monday → 0', () => {
    // 1x/week: week 2026-08-17..23 had no entries (Sun 2026-08-23 missed); logged Mon 2026-08-24, today Wed.
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 1 }, created_at: '2026-08-03T12:00:00Z' });
    expect(habitDaysLate(weekly, [done('2026-08-10'), done('2026-08-24')], TODAY, 'UTC', '2026-08-03')).toBe(0);
    // An entry that does not meet the done rule does not break the run.
    const count = habit({ type: 'count', target_value: 5, schedule_type: 'times_per_week', schedule_config: { times: 1 }, created_at: '2026-08-03T12:00:00Z' });
    expect(habitDaysLate(count, [done('2026-08-10', { value: 5 }), done('2026-08-24', { value: 1 })], TODAY, 'UTC', '2026-08-03')).toBe(3);
  });

  it('habit created yesterday with no completions → daysLate <= 1', () => {
    const fresh = habit({ created_at: '2026-08-25T20:00:00Z' });
    expect(late(fresh, [])).toBeLessThanOrEqual(1);
  });

  it('never counts days before firstDayKey', () => {
    // The habit row is old, but the caller says it started on 2026-08-24.
    expect(late(habit({ created_at: '2026-06-01T00:00:00Z' }), [], '2026-08-24')).toBe(2);
    expect(late(habit(), [], TODAY)).toBe(0);
    expect(late(habit(), [], '2026-08-27')).toBe(0);
  });

  it('caps at the 60-day lookback', () => {
    expect(HABIT_LATENESS_LOOKBACK_DAYS).toBe(60);
    expect(late(habit({ created_at: '2026-03-01T00:00:00Z' }), [])).toBe(60);
    // Non-daily schedules stay at the cap instead of drifting with the first in-window due date.
    const mondays = habit({ schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-03-01T00:00:00Z' });
    expect(late(mondays, [])).toBe(60);
  });

  it('history start covers the lookback plus its Monday week', () => {
    // 60 days before 2026-08-26 is Sat 2026-06-27; its Monday is 2026-06-22.
    expect(habitLatenessHistoryStart(TODAY)).toBe('2026-06-22');
  });
});

describe('habitDaysLate with break days', () => {
  const span = (start: number, end: number) => new Set(Array.from({ length: end - start + 1 }, (_, i) => `2026-08-${String(start + i).padStart(2, '0')}`));
  const doneThrough20 = Array.from({ length: 20 }, (_, i) => done(`2026-08-${String(i + 1).padStart(2, '0')}`));

  it('habitDaysLate ignores a missed run inside a break', () => {
    expect(habitDaysLate(habit(), doneThrough20, TODAY, 'UTC', '2026-08-01')).toBe(5);
    expect(habitDaysLate(habit(), doneThrough20, TODAY, 'UTC', '2026-08-01', span(21, 25))).toBe(0);
  });

  it('counts only non-break days after a break', () => {
    // Break 21–23, missed 24 and 25 → late since 24, today the 26th → 2.
    expect(habitDaysLate(habit(), doneThrough20, TODAY, 'UTC', '2026-08-01', span(21, 23))).toBe(2);
  });

  it('weekly quota is not late while break days shrink the week', () => {
    // 3×/week, Mon 24 + Tue 25 on break, nothing logged; today Wed 26. Target 3 over Wed–Sun (5 days): not late yet.
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 3 } });
    const history = [done('2026-08-17'), done('2026-08-18'), done('2026-08-19')];
    expect(habitDaysLate(weekly, history, TODAY, 'UTC', '2026-08-01', span(24, 25))).toBe(0);
  });

  it('weekly quota excludes break days from days left in the week', () => {
    // 3×/week; Fri 28 – Sun 30 on break, so Wed 26 and Thu 27 remain: available 4 (Mon–Thu), target 3.
    // Nothing logged Mon/Tue: Mon needs 3 - 3 = 0, Tue needs 3 - 2 = 1 → missed on Tue → 1 day late on Wed.
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 3 } });
    const history = [done('2026-08-17'), done('2026-08-18'), done('2026-08-19')];
    expect(habitDaysLate(weekly, history, TODAY, 'UTC', '2026-08-01')).toBe(0);
    expect(habitDaysLate(weekly, history, TODAY, 'UTC', '2026-08-01', span(28, 30))).toBe(1);
  });

  it('an entry done on a break day ends an earlier miss run (daily)', () => {
    // Missed 21, break 22–24 with an entry on 23, missed 25 → late since 25 → 1 on the 26th.
    expect(habitDaysLate(habit(), [...doneThrough20, done('2026-08-23')], TODAY, 'UTC', '2026-08-01', span(22, 24))).toBe(1);
    // Without the break-day entry the run starts on 21: 5 days minus 3 break days.
    expect(habitDaysLate(habit(), doneThrough20, TODAY, 'UTC', '2026-08-01', span(22, 24))).toBe(2);
  });

  it('an entry done on a break day ends an earlier miss run (weekly quota)', () => {
    // 1×/week: week 17–23 missed (Sun 23 is the miss); Mon 24 is a break day with an entry; today Wed 26.
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 1 } });
    expect(habitDaysLate(weekly, [done('2026-08-10'), done('2026-08-24')], TODAY, 'UTC', '2026-08-01', span(24, 24))).toBe(0);
  });
});

describe('habitDaysLate with carry-over', () => {
  it('a done-late entry on the missed day counts as done, so the badge clears', () => {
    // Mondays only; Monday 2026-08-24 missed, today is Wednesday.
    const specific = habit({ schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true });
    expect(late(specific, [done('2026-08-17')])).toBe(2);
    expect(late(specific, [done('2026-08-17'), done('2026-08-24', { completed_late: true })])).toBe(0);
  });
});
