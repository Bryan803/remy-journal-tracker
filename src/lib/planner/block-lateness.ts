// Late state of Planner habit blocks, computed with the push nudge rules (buildNudgeCandidates in
// supabase/functions/_shared/nudge-sources.ts) so a block's badge shows the same day count as its nudge.
// tests/unit/lib/planner/block-lateness.test.ts runs both over the same cases; edit both sides together.
import { addCalendarDays, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { getWeeklyQuotaProgress, startOfMondayWeek } from '@/lib/habits/schedule-rules';
import { HABIT_LATENESS_LOOKBACK_DAYS } from '@/lib/habits/lateness';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { firstMissedDateKey } from '@/lib/lateness';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import type { Habit, HabitCompletion } from '@/types/database';
import type { PlannerBlock, PlannerBlockException } from '@/types/planner';

export interface HabitBlockLate {
  /** First date of this block's own current undone run: its occurrences from here until today are undone. */
  runStart: string;
  /** Earliest runStart across the habit's blocks, as the push nudge groups by habit. N = daysLate(lateSince, today). */
  lateSince: string;
}

export interface HabitBlockLatenessInput {
  /** All enabled blocks that can have occurred by today (not only the viewed week's). */
  blocks: readonly PlannerBlock[];
  /** Exceptions whose original or moved date falls between habitLatenessHistoryStart(today) and today (loadLatenessBlockExceptions). */
  blockExceptions: readonly PlannerBlockException[];
  /** Visible habits; a block whose habit is absent yields nothing. */
  habits: readonly Habit[];
  /** Completions from habitLatenessHistoryStart(today) through today. */
  completions: readonly HabitCompletion[];
  todayKey: string;
  timeZone: string;
  /** Local break days: never scheduled, and the weekly quota target is break-adjusted. Pass the same set to daysLate. */
  breakDays?: ReadonlySet<string>;
}

/** Late habit blocks keyed by block id; blocks that are on time are absent. */
export function habitBlockLateness(input: HabitBlockLatenessInput): Record<string, HabitBlockLate> {
  const { todayKey, timeZone, breakDays } = input;
  const windowStart = addCalendarDays(todayKey, -HABIT_LATENESS_LOOKBACK_DAYS);
  const habits = new Map(input.habits.map((habit) => [habit.id, habit]));
  const completionByDate = new Map(input.completions.map((row) => [`${row.habit_id}:${row.completed_date}`, row]));
  // Occurrence dates (moved dates applied, skipped ones dropped) from the Planner's own expansion rules.
  const expand = (block: PlannerBlock, habit: Habit, rangeStart: string, rangeEnd: string) => buildPlannerOccurrences({
    calendars: [], events: [], eventExceptions: [], blocks: [block], blockExceptions: [...input.blockExceptions], tasks: [],
    habits: [habit], notes: [], externalConnections: [], externalCalendars: [], externalEvents: [], rangeStart, rangeEnd, timeZone,
  }).map((occurrence) => occurrence.dateKey);

  const runStarts = new Map<string, { habitId: string; runStart: string }>();
  for (const block of input.blocks) {
    if (block.source_type !== 'habit' || !block.is_enabled || !block.habit_id) continue;
    const habit = habits.get(block.habit_id);
    if (!habit) continue;
    const firstDay = dateKeyFromTimestamp(habit.created_at, timeZone);
    const scheduled = expand(block, habit, windowStart, todayKey).filter((date) => date >= windowStart && date >= firstDay && !breakDays?.has(date));

    let isDone: (date: string) => boolean;
    if (habit.schedule_type === 'times_per_week') {
      // The block's k-th date in a Monday week is done once the week holds min(quota, k) done entries, logged on any day.
      const credited = new Map<string, Set<string>>();
      isDone = (date) => {
        const weekStart = startOfMondayWeek(date);
        let dates = credited.get(weekStart);
        if (!dates) {
          const weekEnd = addCalendarDays(weekStart, 6);
          const progress = getWeeklyQuotaProgress(habit, input.completions, weekStart, timeZone, breakDays)!;
          const ranked = expand(block, habit, weekStart, weekEnd).filter((key) => key >= weekStart && key <= weekEnd && key >= firstDay && !breakDays?.has(key)).sort();
          // progress.completed may be capped at target; completed >= min(target, k) is unaffected by that cap.
          dates = new Set(ranked.filter((_, index) => progress.completed >= Math.min(progress.target, index + 1)));
          credited.set(weekStart, dates);
        }
        return dates.has(date);
      };
    } else {
      isDone = (date) => isHabitCompletionComplete(habit, completionByDate.get(`${habit.id}:${date}`));
    }

    const done = new Set(scheduled.filter(isDone));
    // An entry done on a break day is done work: it counts as a scheduled, done date and ends an earlier miss run.
    for (const row of input.completions) {
      const date = row.completed_date;
      if (row.habit_id !== habit.id || !breakDays?.has(date) || date < windowStart || date < firstDay || date > todayKey || done.has(date) || !isHabitCompletionComplete(habit, row)) continue;
      scheduled.push(date);
      done.add(date);
    }

    let runStart = firstMissedDateKey(scheduled, done, todayKey);
    if (runStart === null) continue;
    // The run reaches the window's first scheduled date and the schedule predates the window: it began at or before
    // windowStart, so stay at the cap instead of drifting down for non-daily schedules.
    if (firstDay < windowStart && block.start_date < windowStart && runStart === [...scheduled].sort()[0]) runStart = windowStart;
    if (runStart < windowStart) runStart = windowStart;
    runStarts.set(block.id, { habitId: habit.id, runStart });
  }

  const lateSinceByHabit = new Map<string, string>();
  for (const { habitId, runStart } of runStarts.values()) {
    const current = lateSinceByHabit.get(habitId);
    if (!current || runStart < current) lateSinceByHabit.set(habitId, runStart);
  }
  return Object.fromEntries([...runStarts].map(([blockId, { habitId, runStart }]) => [blockId, { runStart, lateSince: lateSinceByHabit.get(habitId)! }]));
}
