import type { Habit, HabitCompletion } from '@/types/database';
import { startOfCalendarWeek } from '@/lib/calendar-date';
import { isHabitCompletionComplete } from './status';

/** The habit's newest entry with a number, dated from `fromDateKey` (when given) up to the day before `dateKey`. */
function previousNumericEntry(habit: Habit, completions: readonly HabitCompletion[], dateKey: string, fromDateKey = ''): HabitCompletion | null {
  let latest: HabitCompletion | null = null;
  for (const entry of completions) {
    if (entry.habit_id !== habit.id || entry.completed_date >= dateKey || entry.completed_date < fromDateKey) continue;
    if (entry.value === null || !Number.isFinite(entry.value)) continue;
    if (!latest || entry.completed_date > latest.completed_date) latest = entry;
  }
  return latest;
}

/**
 * Where a weekly quota count starts on a day with no number of its own: the unfinished count from earlier in the same
 * Monday week, or 0 once that count reached its target (the next session starts fresh). Saving on the day stores the
 * running total, so a session finished over several days completes on the day it reaches the target.
 */
export function carriedCountValue(habit: Habit, completions: readonly HabitCompletion[], dateKey: string): number {
  if (habit.type !== 'count' || habit.schedule_type !== 'times_per_week') return 0;
  const previous = previousNumericEntry(habit, completions, dateKey, startOfCalendarWeek(dateKey));
  return previous && !isHabitCompletionComplete(habit, previous) ? previous.value ?? 0 : 0;
}

/** A number tracker's last logged value before `dateKey`, or null when the given completions hold none. */
export function lastTrackerValue(habit: Habit, completions: readonly HabitCompletion[], dateKey: string): number | null {
  if (habit.type !== 'tracker' || habit.tracker_mode !== 'number') return null;
  return previousNumericEntry(habit, completions, dateKey)?.value ?? null;
}
