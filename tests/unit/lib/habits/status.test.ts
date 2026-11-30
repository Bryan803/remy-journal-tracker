import { describe, expect, it } from 'vitest';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { Habit, HabitCompletion } from '@/types/database';

const habit = (type: Habit['type'], target = 1): Habit => ({ id: 'habit-1', user_id: 'user-1', category_id: null, name: 'Test', description: null, type, target_value: target, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '', updated_at: '' });
const completion = (values: Partial<HabitCompletion>): HabitCompletion => ({ id: 'completion-1', habit_id: 'habit-1', completed_date: '2026-08-02', completed: false, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...values });

describe('habit completion status', () => {
  it('uses the boolean completion for yes/no habits', () => expect(isHabitCompletionComplete(habit('yes_no'), completion({ completed: true }))).toBe(true));
  it('counts either explicit tracker answer as logged and keeps unanswered distinct', () => {
    expect(isHabitCompletionComplete(habit('tracker'), completion({ tracker_response: true }))).toBe(true);
    expect(isHabitCompletionComplete(habit('tracker'), completion({ tracker_response: false }))).toBe(true);
    expect(isHabitCompletionComplete(habit('tracker'), completion({ tracker_response: null }))).toBe(false);
  });
  it('compares tracked values with their target', () => expect(isHabitCompletionComplete(habit('count', 3), completion({ value: 2 }))).toBe(false));
  it('does not allow a manual flag to bypass count or timed targets', () => expect(isHabitCompletionComplete(habit('count', 3), completion({ completed: true, value: 1 }))).toBe(false));
  it('requires a saved recorded time for clock-time habits', () => expect(isHabitCompletionComplete(habit('time'), completion({ completed: true, completed_time: null }))).toBe(false));
  it('accepts text or an image for input habits', () => expect(isHabitCompletionComplete(habit('input'), completion({ input_text: 'Done' }))).toBe(true));
  it('treats a missing completion as not complete', () => expect(isHabitCompletionComplete(habit('timed', 60), null)).toBe(false));
});
