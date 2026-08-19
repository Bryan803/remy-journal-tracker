import { describe, expect, it } from 'vitest';
import { getWeeklyQuotaProgress, startOfMondayWeek } from '@/lib/habits/scheduling';
import type { Habit, HabitCompletion } from '@/types/database';

const habit: Habit = { id: 'weekly', user_id: 'user', category_id: null, name: 'Gym', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 3 }, is_active: true, created_at: '2026-08-19T03:00:00Z', updated_at: '' };
const completion = (date: string, id = date): HabitCompletion => ({ id, habit_id: 'weekly', completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, created_at: '' });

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
