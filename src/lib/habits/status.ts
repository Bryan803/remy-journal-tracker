import type { Habit, HabitCompletion } from '@/types/database';

export function isHabitCompletionComplete(habit: Habit, completion?: HabitCompletion | null) {
  if (!completion) return false;
  switch (habit.type) {
    case 'count':
    case 'timed':
      return (completion.value ?? 0) >= (habit.target_value ?? 0);
    case 'input':
      return Boolean(completion.input_text || completion.input_image_url);
    default:
      return completion.completed;
  }
}
