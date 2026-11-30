// Home's carried rows: which carry-over habits get one extra row today for their missed scheduled day M.
import type { Habit, HabitCompletion } from '@/types/database';
import { getCarriedMiss, getCarryOverDateKey } from './carry-over';

export interface CarriedRow {
  habitId: string;
  /** The missed scheduled day M the row records against. */
  dateKey: string;
}

export const carriedRowKey = (row: CarriedRow) => `${row.habitId}:${row.dateKey}`;

/** Loaded history with entries edited on this screen replacing the same habit and date. */
export function mergeCompletionHistory(history: readonly HabitCompletion[], local: readonly HabitCompletion[]): HabitCompletion[] {
  const localKeys = new Set(local.map((item) => `${item.habit_id}:${item.completed_date}`));
  return [...history.filter((item) => !localKeys.has(`${item.habit_id}:${item.completed_date}`)), ...local];
}

/**
 * Carried rows as of todayKey. `missed` are the rows getCarriedMiss still reports (M has no done entry). A row in
 * `kept` (shown earlier on this screen) also stays while M's entry is done late, so a ticked row shows done until
 * Home reloads; after a reload M is done and the row is gone.
 */
export function listCarriedRows(
  habits: readonly Habit[],
  completions: readonly HabitCompletion[],
  todayKey: string,
  timeZone: string,
  breakSet: ReadonlySet<string>,
  kept: ReadonlySet<string> = new Set(),
): { rows: CarriedRow[]; missed: CarriedRow[] } {
  const rows: CarriedRow[] = [];
  const missed: CarriedRow[] = [];
  for (const habit of habits) {
    if (!habit.carry_over) continue;
    const miss = getCarriedMiss(habit, completions, todayKey, timeZone, breakSet);
    if (miss) {
      const row = { habitId: habit.id, dateKey: miss.missedDateKey };
      rows.push(row);
      missed.push(row);
      continue;
    }
    const dateKey = getCarryOverDateKey(habit, todayKey, timeZone, breakSet);
    if (!dateKey || !kept.has(`${habit.id}:${dateKey}`)) continue;
    const entry = completions.find((item) => item.habit_id === habit.id && item.completed_date === dateKey);
    if (entry?.completed_late) rows.push({ habitId: habit.id, dateKey });
  }
  return { rows, missed };
}
