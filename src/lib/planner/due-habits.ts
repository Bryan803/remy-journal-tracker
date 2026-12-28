import { addCalendarDays, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { startOfMondayWeek } from '@/lib/habits/schedule-rules';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerOccurrence, PlannerTrayHabit } from '@/types/planner';

interface SelectPlannerHabitTrayInput {
  /** All visible habits (used to resolve any habit-block links). */
  habits: Habit[];
  /** Habits already computed as due on the selected date (may contain duplicates). */
  dueHabits: Habit[];
  /** Enabled habit/task blocks in range. */
  blocks: PlannerBlock[];
  /** Normalized occurrences for the loaded range (habit-block occurrences respect skipped exceptions). */
  occurrences: PlannerOccurrence[];
  /** The date the planner is focused on. */
  selectedDateKey: string;
  timeZone?: string;
  /** UTC weekday (0–6) of the selected date. Accepted for callers; occurrences already encode weekday. */
  weekday?: number;
}

/** All eligible habits, due first, with plans retained and marked. Skipped occurrences do not count.
 * Privacy filtering belongs to the caller: omit locked private habits from habits and dueHabits. */
export function selectPlannerHabitTray({ habits, dueHabits, blocks, occurrences, selectedDateKey, timeZone = 'UTC' }: SelectPlannerHabitTrayInput): PlannerTrayHabit[] {
  const weekStart = startOfMondayWeek(selectedDateKey);
  const weekEnd = addCalendarDays(weekStart, 6);
  const blockById = new Map(blocks.filter((block) => block.is_enabled && block.source_type === 'habit').map((block) => [block.id, block]));
  const plannedOnDate = new Set<string>();
  const plannedThisWeek = new Set<string>();
  for (const occurrence of occurrences) {
    if (occurrence.kind !== 'habit') continue;
    const block = blockById.get(occurrence.sourceId);
    if (!block?.habit_id) continue;
    if (occurrence.dateKey === selectedDateKey) plannedOnDate.add(block.habit_id);
    if (!block.is_one_off && occurrence.dateKey >= weekStart && occurrence.dateKey <= weekEnd) plannedThisWeek.add(block.habit_id);
  }
  const eligible = new Map(habits.filter((habit) => habit.is_active && dateKeyFromTimestamp(habit.created_at, timeZone) <= selectedDateKey).map((habit) => [habit.id, habit]));
  const dueIds = new Set(dueHabits.map((habit) => habit.id));
  const seen = new Set<string>();
  return [...dueHabits, ...habits].flatMap((candidate) => {
    const habit = eligible.get(candidate.id);
    if (!habit || seen.has(habit.id)) return [];
    seen.add(habit.id);
    const isPlannedOnDate = plannedOnDate.has(habit.id);
    const isPlannedThisWeek = plannedThisWeek.has(habit.id);
    return [{ ...habit, isDue: dueIds.has(habit.id), isPlannedOnDate, isPlannedThisWeek,
      isPlanned: isPlannedOnDate || (habit.schedule_type === 'times_per_week' && isPlannedThisWeek) }];
  });
}
