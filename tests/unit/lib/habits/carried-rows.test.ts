import { describe, expect, it } from 'vitest';
import { listCarriedRows } from '@/lib/habits/carried-rows';
import type { Habit, HabitCompletion } from '@/types/database';

// Monday.
const TODAY = '2026-11-30';
const habit = (overrides: Partial<Habit>): Habit => ({ id: 'h', user_id: 'u', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1, 4, 6] }, is_active: true, carry_over: true, created_at: '2026-10-01T08:00:00Z', updated_at: '', ...overrides });
const entry = (habitId: string, date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: `${habitId}:${date}`, habit_id: habitId, completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });

describe('listCarriedRows', () => {
  const stretch = habit({ id: 'stretch' });
  const read = habit({ id: 'read', schedule_type: 'every_x_days', schedule_config: { interval: 3, start_date: '2026-11-03' } });

  it('gives no carried row to a habit due today, even with its previous scheduled day missed or kept on screen', () => {
    const history = [entry('read', '2026-11-27', { completed_late: true })];
    const kept = new Set(['stretch:2026-11-28', 'read:2026-11-27']);
    expect(listCarriedRows([stretch, read], history, TODAY, 'UTC', new Set(), kept)).toEqual({ rows: [], missed: [] });
  });

  it('gives one carried row for M on a day that is not scheduled', () => {
    // Sunday: Stretch last ran Saturday (missed); Read's last day was Friday 27th (missed).
    expect(listCarriedRows([stretch, read], [], '2026-11-29', 'UTC', new Set()).rows).toEqual([
      { habitId: 'stretch', dateKey: '2026-11-28' },
      { habitId: 'read', dateKey: '2026-11-27' },
    ]);
  });

  it('agrees with the day boundary in a non-UTC time zone', () => {
    // Created late on 30 Sep UTC, which is already 1 Oct in Bangkok; weekdays come from the local date key.
    const local = habit({ id: 'local', created_at: '2026-09-30T20:00:00Z' });
    expect(listCarriedRows([local], [], TODAY, 'Asia/Bangkok', new Set()).rows).toEqual([]);
    expect(listCarriedRows([local], [], '2026-12-01', 'Asia/Bangkok', new Set()).rows).toEqual([{ habitId: 'local', dateKey: TODAY }]);
  });
});
