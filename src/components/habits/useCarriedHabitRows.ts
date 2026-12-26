'use client';

import { useMemo, useState } from 'react';
import { carriedRowKey, listCarriedRows, mergeCompletionHistory, type CarriedRow } from '@/lib/habits/carried-rows';
import type { Habit, HabitCompletion } from '@/types/database';

const NO_ROWS: CarriedRow[] = [];
const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * Home's carried rows for the viewed date: only when it is today, today is not a break day and the lateness history
 * loaded (without it, whether M is done is unknown). Rows shown once on this screen stay that day while M is done late.
 */
export function useCarriedHabitRows({ habits, lateHistory, completions, viewedDateKey, todayKey, timeZone, breakSet }: {
  habits: readonly Habit[];
  lateHistory: readonly HabitCompletion[] | undefined;
  completions: readonly HabitCompletion[];
  viewedDateKey: string;
  todayKey: string;
  timeZone: string;
  breakSet: ReadonlySet<string>;
}): CarriedRow[] {
  const [shown, setShown] = useState({ day: todayKey, keys: NO_KEYS });
  const kept = shown.day === todayKey ? shown.keys : NO_KEYS;
  const active = Boolean(lateHistory) && viewedDateKey === todayKey && !breakSet.has(todayKey);
  const { rows, missed } = useMemo(
    () => active && lateHistory
      ? listCarriedRows(habits, mergeCompletionHistory(lateHistory, completions), todayKey, timeZone, breakSet, kept)
      : { rows: NO_ROWS, missed: NO_ROWS },
    [active, habits, lateHistory, completions, todayKey, timeZone, breakSet, kept],
  );
  // Remember rows as they appear (adjusted during render, like HabitGroup's captured order).
  const added = missed.filter((row) => !kept.has(carriedRowKey(row)));
  if (added.length) setShown({ day: todayKey, keys: new Set([...kept, ...added.map(carriedRowKey)]) });
  return rows;
}
