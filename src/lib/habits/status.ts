import type { Habit, HabitCompletion } from '@/types/database';

/** Product completion contract: yes/no uses its check-off flag; count/timed must reach target;
 * clock time needs both a saved completion and recorded time; input needs text or an image. */
export function isHabitCompletionComplete(habit: Habit, completion?: HabitCompletion | null): boolean {
  if (!completion) return false;
  switch (habit.type) {
    case 'tracker':
      return habit.tracker_mode === 'number'
        ? completion.value !== null && Number.isFinite(completion.value)
        : completion.tracker_response !== null && completion.tracker_response !== undefined;
    case 'count':
      return habit.target_value !== null && (completion.value ?? 0) >= habit.target_value;
    case 'timed':
      // Timed habits complete at target, or when the user explicitly stops and marks the
      // session done (allowing a shorter-than-target session to still count).
      return completion.completed || (habit.target_value !== null && (completion.value ?? 0) >= habit.target_value);
    case 'time':
      return completion.completed && Boolean(completion.completed_time);
    case 'input':
      return Boolean(completion.input_text || completion.input_image_url);
    default:
      return completion.completed;
  }
}
