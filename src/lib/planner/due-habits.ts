import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerOccurrence } from '@/types/planner';

export interface SelectUnplannedDueHabitsInput {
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
  /** UTC weekday (0–6) of the selected date. Accepted for callers; occurrences already encode weekday. */
  weekday?: number;
}

/**
 * Returns the habits that are due on `selectedDateKey` but are NOT already planned as a habit
 * block on that day, deduplicated by id. A habit is considered planned when it has a habit-block
 * occurrence on the selected date — occurrences are used (not raw blocks) so cancelled/skipped
 * block exceptions correctly leave the habit in the Due list.
 */
export function selectUnplannedDueHabits({ habits, dueHabits, blocks, occurrences, selectedDateKey }: SelectUnplannedDueHabitsInput): Habit[] {
  // Habit blocks that actually occur on the selected day (skipped exceptions are already dropped
  // from `occurrences`). Occurrence.sourceId is the block id for habit occurrences.
  const plannedBlockIds = new Set(
    occurrences.filter((occurrence) => occurrence.kind === 'habit' && occurrence.dateKey === selectedDateKey).map((occurrence) => occurrence.sourceId),
  );
  const plannedHabitIds = new Set(
    blocks
      .filter((block) => block.source_type === 'habit' && block.habit_id && plannedBlockIds.has(block.id))
      .map((block) => block.habit_id as string),
  );
  void habits; // habits kept in the signature for callers/tests that resolve names; not needed here.

  const seen = new Set<string>();
  const result: Habit[] = [];
  for (const habit of dueHabits) {
    if (plannedHabitIds.has(habit.id)) continue;
    if (seen.has(habit.id)) continue;
    seen.add(habit.id);
    result.push(habit);
  }
  return result;
}
