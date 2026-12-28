import { describe, expect, it } from 'vitest';
import { getWeeklyQuotaProgress, isWeeklyQuotaHiddenOn, startOfMondayWeek } from '@/lib/habits/scheduling';
import type { Habit, HabitCompletion } from '@/types/database';

const habit: Habit = { id: 'weekly', user_id: 'user', category_id: null, name: 'Gym', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 3 }, is_active: true, carry_over: false, created_at: '2026-08-19T03:00:00Z', updated_at: '' };
const completion = (date: string, id = date): HabitCompletion => ({ id, habit_id: 'weekly', completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });

describe('weekly quota progress', () => {
  it('uses profile-local Monday through Sunday boundaries', () => {
    expect(startOfMondayWeek('2026-08-23')).toBe('2026-08-17');
    expect(startOfMondayWeek('2026-08-24')).toBe('2026-08-24');
  });

  it('counts at most one qualifying occurrence per date after creation', () => {
    const result = getWeeklyQuotaProgress(habit, [completion('2026-08-18'), completion('2026-08-19'), completion('2026-08-19', 'duplicate'), completion('2026-08-21')], '2026-08-21', 'UTC')!;
    expect(result).toMatchObject({ weekStart: '2026-08-17', weekEnd: '2026-08-23', completed: 2, target: 3, isMet: false });
  });
});

describe('weekly quota with break days', () => {
  // Week of Monday 2026-08-24 .. Sunday 2026-08-30; habit predates it.
  const older: Habit = { ...habit, created_at: '2026-08-01T03:00:00Z' };
  const days = (start: number, end: number) => new Set(Array.from({ length: end - start + 1 }, (_, i) => `2026-08-${String(start + i).padStart(2, '0')}`));

  it('quota 3×/week with 4 break days → target 3', () => {
    expect(getWeeklyQuotaProgress(older, [], '2026-08-26', 'UTC', days(24, 27))).toMatchObject({ target: 3, isMet: false, isBreakWeek: false });
  });

  it('quota 3×/week with 5 break days → target 2', () => {
    expect(getWeeklyQuotaProgress(older, [completion('2026-08-29'), completion('2026-08-30')], '2026-08-26', 'UTC', days(24, 28))).toMatchObject({ target: 2, completed: 2, isMet: true });
  });

  it('full-break week → skipped', () => {
    expect(getWeeklyQuotaProgress(older, [], '2026-08-26', 'UTC', days(24, 30))).toMatchObject({ target: 0, remaining: 0, isMet: true, isBreakWeek: true });
  });

  it('counts completions logged on break days', () => {
    expect(getWeeklyQuotaProgress(older, [completion('2026-08-24'), completion('2026-08-29')], '2026-08-26', 'UTC', days(24, 28))).toMatchObject({ target: 2, completed: 2, isMet: true });
  });

  it('caps the target by the days left after the habit’s first day', () => {
    const lateStart: Habit = { ...habit, created_at: '2026-08-29T03:00:00Z' };
    expect(getWeeklyQuotaProgress(lateStart, [], '2026-08-29', 'UTC')).toMatchObject({ target: 2 });
  });
});

describe('isWeeklyQuotaHiddenOn', () => {
  // Week of Monday 2026-08-24 .. Sunday 2026-08-30; quota 2, habit predates it.
  const weekly: Habit = { ...habit, schedule_config: { times: 2 }, created_at: '2026-08-01T03:00:00Z' };
  const met = [completion('2026-08-24'), completion('2026-08-25')];

  it('hides on a later day once completions before that day met the quota', () => {
    expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-26', 'UTC')).toBe(true);
    expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-30', 'UTC')).toBe(true);
  });

  it('stays visible on the day the quota is reached', () => {
    expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-25', 'UTC')).toBe(false);
  });

  it('stays visible while the quota is not yet met before the day', () => {
    expect(isWeeklyQuotaHiddenOn(weekly, [completion('2026-08-24')], '2026-08-27', 'UTC')).toBe(false);
  });

  it('never hides an allow-over-target habit', () => {
    expect(isWeeklyQuotaHiddenOn({ ...weekly, allow_over_target: true }, met, '2026-08-26', 'UTC')).toBe(false);
  });

  it('shows again the following week', () => {
    expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-31', 'UTC')).toBe(false);
  });

  it('ignores incomplete completions', () => {
    expect(isWeeklyQuotaHiddenOn(weekly, [completion('2026-08-24'), { ...completion('2026-08-25'), completed: false }], '2026-08-26', 'UTC')).toBe(false);
  });

  it('never hides non-weekly habits', () => {
    expect(isWeeklyQuotaHiddenOn({ ...weekly, schedule_type: 'daily' }, met, '2026-08-26', 'UTC')).toBe(false);
  });

  describe('break weeks', () => {
    const allWeek = new Set(['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30']);

    it('a full-break week stays visible until the plain quota has been met', () => {
      expect(isWeeklyQuotaHiddenOn(weekly, [], '2026-08-26', 'UTC', allWeek)).toBe(false);
      expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-26', 'UTC', allWeek)).toBe(true);
    });

    it('a partial break keeps the weekly-progress target: met before the day still hides', () => {
      // Breaks Mon-Fri leave Sat+Sun: target stays 2. Completions logged on break days still count.
      const monToFri = new Set(['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28']);
      expect(isWeeklyQuotaHiddenOn(weekly, met, '2026-08-29', 'UTC', monToFri)).toBe(true);
      expect(isWeeklyQuotaHiddenOn(weekly, [completion('2026-08-24')], '2026-08-29', 'UTC', monToFri)).toBe(false);
    });

    it('a break that lowers the target hides once the lowered target is met before the day', () => {
      // Quota 3, breaks Mon-Fri → target 2.
      const three: Habit = { ...weekly, schedule_config: { times: 3 } };
      const monToFri = new Set(['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28']);
      expect(isWeeklyQuotaHiddenOn(three, met, '2026-08-29', 'UTC', monToFri)).toBe(true);
      expect(isWeeklyQuotaHiddenOn(three, met, '2026-08-29', 'UTC')).toBe(false);
    });
  });
});
