import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCarriedHabitRows } from '@/components/habits/useCarriedHabitRows';
import type { Habit, HabitCompletion } from '@/types/database';

// Both habits run on Mondays only and missed 2026-11-23; the week goes on from Wednesday.
const MISSED = '2026-11-23';
const habit = (id: string): Habit => ({ id, user_id: 'u', category_id: null, name: id, description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1] }, is_active: true, carry_over: true, created_at: '2026-11-01T00:00:00Z', updated_at: '' });
const doneLate = (habitId: string): HabitCompletion => ({ id: `${habitId}-late`, habit_id: habitId, completed_date: MISSED, completed: true, value: null, input_text: null, input_image_url: null, completed_late: true, created_at: '' });
const props = (today: string, completions: HabitCompletion[]) => ({ habits: [habit('run'), habit('read')], lateHistory: [], completions, viewedDateKey: today, todayKey: today, timeZone: 'UTC', breakSet: new Set<string>() });

describe('useCarriedHabitRows', () => {
  it('keeps a row done late for the rest of that day only', () => {
    const { result, rerender } = renderHook(useCarriedHabitRows, { initialProps: props('2026-11-25', []) });
    expect(result.current.map((row) => row.habitId)).toEqual(['run', 'read']);

    rerender(props('2026-11-25', [doneLate('run')]));
    expect(result.current.map((row) => row.habitId)).toEqual(['run', 'read']);

    rerender(props('2026-11-26', [doneLate('run')]));
    expect(result.current.map((row) => row.habitId)).toEqual(['read']);
  });
});
