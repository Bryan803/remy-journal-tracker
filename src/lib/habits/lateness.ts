// Missed-habit lateness for the Home habit list (habit schedule, no blocks). Shares the push nudges' lookback, cap,
// first-day clamp and done rule; weekly quotas use an end-of-week rule instead of block ranks (see habitDaysLate).
// Planner habit blocks follow the push rules exactly: src/lib/planner/block-lateness.ts.
import { addCalendarDays, assertDateKey } from '@/lib/calendar-date';
import { daysLate, firstMissedDateKey } from '@/lib/lateness';
import type { Habit, HabitCompletion } from '@/types/database';
import { getWeeklyQuotaProgress, isHabitDueOnDate, startOfMondayWeek } from './schedule-rules';
import { isHabitCompletionComplete } from './status';

/** Same lookback as NUDGE_LOOKBACK_DAYS: misses older than this are not read, so the count caps here. */
export const HABIT_LATENESS_LOOKBACK_DAYS = 60;

/** First completion date habitDaysLate needs: the Monday of the lookback start's week (weekly quotas need the whole week). */
export function habitLatenessHistoryStart(todayKey: string): string {
  return startOfMondayWeek(addCalendarDays(todayKey, -HABIT_LATENESS_LOOKBACK_DAYS));
}

function dateRange(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let date = start; date <= end; date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}

/**
 * Whole days since the first missed scheduled day of the habit's current undone run (0 when on time).
 * Needs completions from habitLatenessHistoryStart(todayKey) through todayKey. Never counts days before
 * firstDayKey (the habit's first local day). Weekly quota habits are scored per Monday week: day D is done once the
 * week holds at least quota - (days after D through Sunday) done entries, so they are late only once the week can no
 * longer reach its quota, and every done entry's date also counts as a done scheduled day (catching up ends the run). (Planner habit blocks use the push rules instead: see src/lib/planner/block-lateness.ts.)
 * Break days (local date keys) are never scheduled and never counted: the weekly target is break-adjusted, break days
 * are not "days left" in the week, and the day count skips them. An entry done on a break day still counts as a
 * scheduled, done date, so it ends an earlier miss run (same rule as the push nudges).
 */
export function habitDaysLate(
  habit: Habit,
  completions: readonly HabitCompletion[],
  todayKey: string,
  timeZone: string,
  firstDayKey: string,
  breakDays?: ReadonlySet<string>,
): number {
  assertDateKey(todayKey);
  assertDateKey(firstDayKey);
  const windowStart = addCalendarDays(todayKey, -HABIT_LATENESS_LOOKBACK_DAYS);
  const from = firstDayKey > windowStart ? firstDayKey : windowStart;
  if (from > todayKey) return 0;
  const own = completions.filter((completion) => completion.habit_id === habit.id);

  let scheduled: string[];
  let done: Set<string>;
  if (habit.schedule_type === 'times_per_week') {
    // A day only counts once the week could miss its quota: D needs quota - (days after D through Sunday) entries.
    // Earlier days need none, so they are not scheduled (neither done nor missed), like an off day.
    scheduled = [];
    done = new Set();
    for (let weekStart = startOfMondayWeek(from); weekStart <= todayKey; weekStart = addCalendarDays(weekStart, 7)) {
      const progress = getWeeklyQuotaProgress(habit, own, weekStart, timeZone, breakDays);
      if (!progress) continue;
      const week = dateRange(weekStart, progress.weekEnd);
      for (const [index, date] of week.entries()) {
        // Break days are never scheduled and are not "days left" to catch up on.
        if (breakDays?.has(date)) continue;
        const daysLeft = week.slice(index + 1).filter((later) => !breakDays?.has(later)).length;
        const needed = progress.target - daysLeft;
        if (needed <= 0 || date < from || date > todayKey) continue;
        scheduled.push(date);
        // progress.completed may be capped at target; completed >= needed (<= target) is unaffected by that cap.
        if (progress.completed >= needed) done.add(date);
      }
    }
    // A logged entry is done work on its own date: it ends a previous week's miss run even on days a new week does
    // not need yet (otherwise catching up on Monday would leave last week's "Late" in place).
    for (const completion of own) {
      const date = completion.completed_date;
      // Break days included: an entry done on a break day is done work too.
      if (date < from || date > todayKey || !isHabitCompletionComplete(habit, completion)) continue;
      if (!scheduled.includes(date)) scheduled.push(date);
      done.add(date);
    }
    scheduled.sort();
  } else {
    scheduled = dateRange(from, todayKey).filter((date) => isHabitDueOnDate(habit, date, timeZone, breakDays));
    done = new Set(own.filter((completion) => isHabitCompletionComplete(habit, completion)).map((completion) => completion.completed_date));
    // An entry done on a break day counts as a scheduled, done date: it ends an earlier miss run.
    const breakDone = [...done].filter((date) => breakDays?.has(date) && date >= from && date <= todayKey);
    if (breakDone.length) scheduled = [...scheduled, ...breakDone].sort();
  }

  let lateSince = firstMissedDateKey(scheduled, done, todayKey);
  if (lateSince === null) return 0;
  // The run reaches the window's first scheduled date and the habit predates the window: it began at or before
  // windowStart, so stay at the cap instead of drifting down for non-daily schedules (same as the nudges).
  if (firstDayKey < windowStart && lateSince === scheduled[0]) lateSince = windowStart;
  return daysLate(lateSince < windowStart ? windowStart : lateSince, todayKey, breakDays);
}
