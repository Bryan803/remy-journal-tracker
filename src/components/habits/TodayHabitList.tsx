'use client';

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { getHabitsDueOnDate, getWeeklyQuotaProgress, isHabitAvailableOnDate, isWeeklyQuotaHiddenOn } from '@/lib/habits/scheduling';
import { getHabitDayScore } from '@/lib/habits/schedule-rules';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { habitDaysLate, habitLatenessHistoryStart } from '@/lib/habits/lateness';
import { mergeCompletionHistory, type CarriedRow } from '@/lib/habits/carried-rows';
import { getCarryOverDateKey } from '@/lib/habits/carry-over';
import { carriedCountValue, lastTrackerValue } from '@/lib/habits/previous-values';
import { currentOnTimeStreak, type OnTimeStreak } from '@/lib/stats/calculations';
import { breakAwareDaysLate } from '@/lib/breaks';
import { calendarDaysBetween, dateKeyFromTimestamp, formatCalendarDateKey } from '@/lib/calendar-date';
import { LateBadge, StreakChip } from '@/components/ui';
import { YesNoHabit } from './YesNoHabit';
import { TrackerHabit } from './TrackerHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { TimeHabit } from './TimeHabit';
import { InputHabit } from './InputHabit';
import { createHabitCompletionStore, HabitCompletionContext, type HabitCompletionStore } from './useHabitCompletionStore';

type HabitWithCategory = Habit & { categories?: Category | null };

interface TodayHabitListProps {
  habits: HabitWithCategory[];
  plannedHabitIds?: readonly string[];
  showBreakLine?: boolean;
  completions: HabitCompletion[];
  dateKey: string;
  todayKey?: string;
  timeZone: string;
  userId: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  heading?: string;
  completionStore?: HabitCompletionStore;
  /**
   * Completions from habitLatenessHistoryStart(todayKey) through todayKey for these habits. When given and the
   * viewed date is today, late habits show a LateBadge; omit it where that history is not loaded.
   */
  lateHistory?: HabitCompletion[];
  /**
   * Break day keys. On a break day nothing is due: a short line replaces late badges and the list stays open for
   * optional logging. Earlier break days never count toward late badges; all-break weeks read "On break".
   */
  breakDays?: readonly string[];
  /**
   * Home only: leave out weekly quota habits whose quota was already met by completions dated before `dateKey`
   * (see isWeeklyQuotaHiddenOn). They drop out of the rows, the divider and the group counts.
   */
  hideMetWeeklyQuotas?: boolean;
  /**
   * Home only: carry-over habits with one extra row for their missed day M (see useCarriedHabitRows). Shown only
   * when the viewed date is today and not a break day, and only for a row whose date is the habit's current M
   * (getCarryOverDateKey), so a habit due today never gets one; they save for M through the late path.
   */
  carriedRows?: readonly CarriedRow[];
}

type HabitRow = { key: string; habit: HabitWithCategory; dateKey: string; carried: boolean };

const BREAK_LINE = 'On break. Nothing is due, but anything you do still counts.';

export function TodayHabitList({ plannedHabitIds, showBreakLine = true, habits, completions, dateKey, todayKey, timeZone, userId, onUpdate, heading = "Today's Habits", lateHistory, breakDays, completionStore, hideMetWeeklyQuotas = false, carriedRows }: TodayHabitListProps) {
  const [ownedStore] = useState(() => completionStore ?? createHabitCompletionStore(completions, onUpdate));
  const store = completionStore ?? ownedStore;
  const localCompletions = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // A passed-in store is kept current by its owner.
  useEffect(() => { if (!completionStore) store.mergeServerRows(completions); }, [completionStore, store, completions]);
  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const onBreak = breakSet.has(dateKey);
  const dueHabits = useMemo(() => getHabitsDueOnDate(habits, dateKey, timeZone) as HabitWithCategory[], [habits, dateKey, timeZone]);
  // Hiding reads only completions dated before the viewed date (from the optimistic store), so ticking on the viewed
  // date never hides a row live.
  const { weeklyHabits, hiddenWeeklyCount } = useMemo(() => {
    const visible: HabitWithCategory[] = [];
    let hidden = 0;
    for (const habit of habits) {
      if (habit.schedule_type !== 'times_per_week' || !isHabitAvailableOnDate(habit, dateKey, timeZone)) continue;
      if (hideMetWeeklyQuotas && isWeeklyQuotaHiddenOn(habit, localCompletions, dateKey, timeZone, breakSet)) hidden++;
      else visible.push(habit as HabitWithCategory);
    }
    return { weeklyHabits: visible, hiddenWeeklyCount: hidden };
  }, [habits, dateKey, timeZone, hideMetWeeklyQuotas, localCompletions, breakSet]);
  const completionByKey = useMemo(() => new Map(localCompletions.map((item) => [`${item.habit_id}:${item.completed_date}`, item])), [localCompletions]);
  const completionFor = (habitId: string, rowDateKey: string = dateKey) => completionByKey.get(`${habitId}:${rowDateKey}`) ?? null;
  const plannedIds = new Set(plannedHabitIds ?? []);
  const doneIds = habits.filter((habit) => isHabitCompletionComplete(habit, completionFor(habit.id))).map((habit) => habit.id);
  const [retained, setRetained] = useState(() => ({ dateKey, ids: doneIds }));
  const retainedIds = retained.dateKey === dateKey ? [...new Set([...retained.ids, ...doneIds])] : doneIds;
  if (retained.dateKey !== dateKey || retainedIds.length !== retained.ids.length) setRetained({ dateKey, ids: retainedIds });
  const extraHabits = habits.filter((habit) => plannedIds.has(habit.id) || retainedIds.includes(habit.id));
  const planningOnly = Boolean(todayKey && dateKey > todayKey);
  // Entries edited on this screen replace the loaded history for the same habit and date.
  const history = useMemo(() => lateHistory ? mergeCompletionHistory(lateHistory, localCompletions) : null, [lateHistory, localCompletions]);
  const lateDaysByHabit = useMemo(() => {
    const result = new Map<string, number>();
    if (!history || !todayKey || dateKey !== todayKey || onBreak) return result;
    for (const habit of habits) {
      const days = habitDaysLate(habit, history, todayKey, timeZone, dateKeyFromTimestamp(habit.created_at, timeZone), breakSet);
      if (days > 0) result.set(habit.id, days);
    }
    return result;
  }, [history, habits, dateKey, todayKey, timeZone, onBreak, breakSet]);
  // On-time streaks as of the viewed date, from the same loaded history (capped at its start: "5+").
  const streakByHabit = useMemo(() => {
    const result = new Map<string, OnTimeStreak>();
    if (!history || !todayKey || planningOnly) return result;
    const windowStartKey = habitLatenessHistoryStart(todayKey);
    if (dateKey < windowStartKey) return result;
    for (const habit of [...dueHabits, ...weeklyHabits]) {
      const streak = currentOnTimeStreak(habit, history, dateKey, timeZone, breakSet, windowStartKey, todayKey);
      if (streak.count >= 2) result.set(habit.id, streak);
    }
    return result;
  }, [history, todayKey, planningOnly, dateKey, dueHabits, weeklyHabits, timeZone, breakSet]);
  const carried = useMemo(() => {
    if (!carriedRows?.length || !todayKey || dateKey !== todayKey || onBreak) return [];
    const byId = new Map(habits.map((habit) => [habit.id, habit]));
    // Only the habit's current carry-over day M: a habit due today, or a stale M, never gets a second row.
    return carriedRows.flatMap((row) => {
      const habit = byId.get(row.habitId);
      return habit && getCarryOverDateKey(habit, todayKey, timeZone, breakSet) === row.dateKey ? [{ habit, dateKey: row.dateKey }] : [];
    });
  }, [carriedRows, todayKey, dateKey, onBreak, habits, timeZone, breakSet]);
  const groups = (() => {
    const map = new Map<string, { id: string; name: string; color: string; habits: HabitWithCategory[]; carried: { habit: HabitWithCategory; dateKey: string }[] }>();
    const groupFor = (habit: HabitWithCategory) => {
      const key = habit.category_id ?? 'uncategorized';
      const group = map.get(key) ?? { id: key, name: habit.categories?.name ?? 'Uncategorized', color: habit.categories?.color ?? 'var(--muted-foreground)', habits: [], carried: [] };
      map.set(key, group);
      return group;
    };
    for (const habit of [...dueHabits, ...weeklyHabits, ...extraHabits]) {
      const group = groupFor(habit);
      if (!group.habits.some((item) => item.id === habit.id)) group.habits.push(habit);
    }
    for (const row of carried) groupFor(row.habit).carried.push(row);
    return [...map.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  })();

  // Groups open by default when the day is light to read at a glance (≤2 groups or ≤8 due habits);
  // a denser day starts collapsed. Either way, each group's open/closed state is remembered per
  // category id in localStorage.
  const dueCount = dueHabits.length + weeklyHabits.length + carried.length;
  const defaultOpen = groups.length <= 2 || dueCount <= 8;

  const update = (completion?: HabitCompletion) => { if (completion) store.updateNote(completion); };
  const renderHabit = (habit: HabitWithCategory, rowDateKey: string = dateKey, isCarried = false) => {
    const key = `${habit.id}:${rowDateKey}`;
    const planned = plannedIds.has(habit.id) && (!isHabitAvailableOnDate(habit, dateKey, timeZone) || isWeeklyQuotaHiddenOn(habit, localCompletions, dateKey, timeZone, breakSet));
    if (planningOnly) return <PlannedHabit key={key} habit={habit} planned={planned} />;
    const completion = completionFor(habit.id, rowDateKey);
    const props = { habit, completion, dateKey: rowDateKey, onUpdate: update, flat: true as const, late: isCarried };
    let control;
    switch (habit.type) {
      case 'yes_no': control = <YesNoHabit {...props} />; break;
      case 'tracker': control = <TrackerHabit {...props} lastValue={lastTrackerValue(habit, history ?? localCompletions, rowDateKey)} />; break;
      case 'count': control = <CountHabit {...props} carriedValue={carriedCountValue(habit, history ?? localCompletions, rowDateKey)} />; break;
      case 'timed': control = <TimedHabit {...props} />; break;
      case 'time': control = <TimeHabit {...props} />; break;
      case 'input': control = <InputHabit {...props} userId={userId} />; break;
    }
    // One slot above the row: Late wins over everything. A carried row shows only Late, counted from M (the day it
    // records), then Done late once ticked.
    const lateDays = lateDaysByHabit.get(habit.id) ?? 0;
    const doneLate = isHabitCompletionComplete(habit, completion) && completion?.completed_late === true;
    const streak = streakByHabit.get(habit.id);
    let badge: ReactNode = null;
    if (isCarried && todayKey) {
      badge = <>
        {doneLate ? <DoneLateLabel /> : <LateBadge days={breakAwareDaysLate(rowDateKey, todayKey, breakSet)} />}
        <span className="text-xs font-medium text-[var(--muted-foreground)]">from {shortDayLabel(rowDateKey, todayKey)}</span>
      </>;
    } else if (planned) badge = <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">Planned</span>;
    else if (!isHabitAvailableOnDate(habit, dateKey, timeZone)) badge = null;
    else if (lateDays > 0) badge = <LateBadge days={lateDays} />;
    else if (doneLate) badge = <DoneLateLabel tickedDateKey={completion?.completed_at ? dateKeyFromTimestamp(completion.completed_at, timeZone) : null} dateKey={rowDateKey} />;
    else if (streak) badge = <StreakChip count={streak.count} unit={streak.unit} capped={streak.capped} />;
    return <div key={key} data-habit-row={habit.id} data-carried-from={isCarried ? rowDateKey : undefined}>{badge && <div className="flex flex-wrap items-center gap-2 px-2 pt-1">{badge}</div>}{control}</div>;
  };

  const breakLine = showBreakLine && <p className="mb-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">{BREAK_LINE}</p>;
  if (groups.length === 0) {
    if (onBreak) return <div data-testid="today-habits">{breakLine}</div>;
    const allMetLine = hiddenWeeklyCount > 0 && !planningOnly;
    return <div data-testid="today-habits" className="py-8 text-center text-[var(--muted-foreground)]">
      {allMetLine
        ? <><p>Weekly goals already met.</p><p className="mt-1 text-sm">Nice work. They&apos;ll be back next week.</p></>
        : <><p>No habits scheduled for this day.</p><p className="mt-1 text-sm">Add some habits to get started.</p></>}
    </div>;
  }

  return <HabitCompletionContext.Provider value={store}><div data-testid="today-habits">
    <h2 className="sr-only">{heading}</h2>
    {onBreak ? breakLine : planningOnly && <p className="mb-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">Future habits are shown for planning. Results can be recorded on or after the scheduled day.</p>}
    {groups.map(([key, group]) => {
      // Carried rows count and sort with the day's own rows; keys are habitId:date, so they never clash with them.
      const daily: HabitRow[] = [
        ...group.habits.filter((habit) => habit.schedule_type !== 'times_per_week').map((habit) => ({ key: `${habit.id}:${dateKey}`, habit, dateKey, carried: false })),
        ...group.carried.map((row) => ({ key: `${row.habit.id}:${row.dateKey}`, habit: row.habit, dateKey: row.dateKey, carried: true })),
      ];
      const weekly = group.habits.filter((habit) => habit.schedule_type === 'times_per_week');
      const isDone = (row: HabitRow) => isHabitCompletionComplete(row.habit, completionFor(row.habit.id, row.dateKey));
      const dailyScores = daily.map((row) => getHabitDayScore(row.habit, completionFor(row.habit.id, row.dateKey), row.dateKey, timeZone, breakSet));
      const dailyComplete = dailyScores.filter((score) => score.completed).length;
      const dailyScheduled = dailyScores.filter((score) => score.scheduled).length;
      const weeklyProgress = weekly.flatMap((habit) => {
        const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone, breakSet);
        return progress && !progress.isBreakWeek ? [progress] : [];
      });
      const weeklyDone = weeklyProgress.reduce((sum, item) => sum + item.completed, 0);
      const weeklyTarget = weeklyProgress.reduce((sum, item) => sum + item.target, 0);
      const incomplete = daily.filter((row) => !isDone(row));
      const completed = daily.filter(isDone);
      const dailyByKey = new Map(daily.map((row) => [row.key, row]));
      const dailyCount = onBreak ? `On break${dailyComplete > 0 ? ` · ${dailyComplete} done` : ''}` : `${dailyComplete} of ${dailyScheduled} today`;
      const count = `${daily.length ? dailyCount : ''}${daily.length && weeklyTarget ? ' · ' : ''}${weeklyTarget ? `${weeklyDone} of ${weeklyTarget} this week` : ''}`;
      return <HabitGroup key={key} id={group.id} name={group.name} color={group.color} count={count} defaultOpen={defaultOpen} dailyOrder={[...incomplete, ...completed].map((row) => row.key)} renderDaily={(rowKey) => { const row = dailyByKey.get(rowKey)!; return renderHabit(row.habit, row.dateKey, row.carried); }}>
        {weekly.length > 0 && <><div className="flex items-center gap-2 pt-2"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Weekly quota</span><span className="h-px flex-1 bg-[var(--border)]" /></div>{weekly.map((habit) => {
          const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone, breakSet)!;
          return <div key={`weekly:${habit.id}`}><p className="mb-1 px-1 text-xs font-medium text-[var(--muted-foreground)] tabular-nums">{progress.isBreakWeek ? 'On break this week' : `${progress.completed} / ${progress.target} this week`}</p>{renderHabit(habit)}</div>;
        })}</>}
      </HabitGroup>;
    })}
  </div></HabitCompletionContext.Provider>;
}

/**
 * HabitGroup — one category band inside the habits card. Flattened: no bordered card around the
 * rows, only a top rule and a collapsible header. Open/closed state is remembered per category id
 * in localStorage; absent a stored value it falls back to `defaultOpen` (a light day stays open).
 *
 * Daily rows keep the order captured when the group opened, so ticking a habit does not make its
 * row jump. Habits that appear later are appended and removed ones dropped; collapsing and
 * reopening re-applies the incomplete-first `dailyOrder`.
 */
function HabitGroup({ id, name, color, count, defaultOpen, dailyOrder, renderDaily, children }: { id: string; name: string; color: string; count: string; defaultOpen: boolean; dailyOrder: string[]; renderDaily: (id: string) => ReactNode; children: ReactNode }) {
  const storageKey = `remy_home_group_${id}`;
  const [open, setOpen] = useState(defaultOpen);
  const [capturedOrder, setCapturedOrder] = useState<string[] | null>(null);

  // Adjust the captured order during render: capture on open, follow added/removed habits while open.
  const shownOrder = open ? mergeOrder(capturedOrder ?? dailyOrder, dailyOrder) : null;
  if (!sameOrder(shownOrder, capturedOrder)) setCapturedOrder(shownOrder);

  // Read the remembered open/closed state after mount (deferred to avoid a hydration mismatch and a
  // synchronous setState in the effect body). Absent a stored value, the light-day default stands.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(storageKey);
        if (stored === 'open') setOpen(true);
        else if (stored === 'closed') setOpen(false);
      } catch {
        // Ignore unavailable storage.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  const toggle = () => setOpen((value) => {
    const next = !value;
    try { window.localStorage.setItem(storageKey, next ? 'open' : 'closed'); } catch { /* ignore */ }
    return next;
  });

  const panelId = `home-group-${id}`;
  return <div className="border-t border-[var(--border)] first:border-t-0">
    <button type="button" onClick={toggle} aria-expanded={open} aria-controls={panelId} className="interaction-target flex flex-wrap min-h-11 w-full items-center gap-2.5 px-1 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] rounded-lg">
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="min-w-0 grow basis-24 [overflow-wrap:anywhere] font-semibold">{name}</span>
      {count && <span className="text-xs text-[var(--muted-foreground)] tabular-nums">{count}</span>}
      <svg aria-hidden="true" className={`h-4 w-4 shrink-0 text-[var(--muted-foreground)] transition-transform ${open ? '' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 15l6-6 6 6" /></svg>
    </button>
    {open && <div id={panelId} className="space-y-1 pb-2">{shownOrder?.map(renderDaily)}{children}</div>}
  </div>;
}

function mergeOrder(captured: string[], live: string[]) {
  const liveIds = new Set(live);
  const kept = captured.filter((id) => liveIds.has(id));
  const keptIds = new Set(kept);
  return [...kept, ...live.filter((id) => !keptIds.has(id))];
}

function sameOrder(a: string[] | null, b: string[] | null) {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** "Mon" for a day within the last week of `referenceKey`, else a short date ("12 Nov"). */
function shortDayLabel(dayKey: string, referenceKey: string) {
  return Math.abs(calendarDaysBetween(dayKey, referenceKey)) > 6
    ? formatCalendarDateKey(dayKey, { day: 'numeric', month: 'short' })
    : formatCalendarDateKey(dayKey, { weekday: 'short' });
}

/**
 * A done entry recorded late (a hollow variant of the done style), with the day it was ticked when known. The dashed
 * border is the shape cue, so it is mixed from --done (at least 3:1 on the card in every theme); --done-border is 1.74:1 in light.
 */
function DoneLateLabel({ tickedDateKey, dateKey }: { tickedDateKey?: string | null; dateKey?: string }) {
  const ticked = tickedDateKey && dateKey && tickedDateKey > dateKey ? ` · ticked ${shortDayLabel(tickedDateKey, dateKey)}` : '';
  return <span data-done-late="" title="Done late" className="inline-flex items-center rounded-full border border-dashed border-[color-mix(in_srgb,var(--done)_70%,transparent)] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-[var(--done-muted-foreground)]">Done late{ticked}</span>;
}

function PlannedHabit({ habit, planned }: { habit: HabitWithCategory; planned: boolean }) {
  return <article className="flex items-center gap-2 rounded-xl px-2 py-3"><div className="flex min-w-0 flex-1 items-center gap-2">{habit.categories && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}<div className="min-w-0"><p className="min-w-0 truncate font-medium">{habit.name}</p>{habit.description && <p className="truncate text-sm text-[var(--muted-foreground)]">{habit.description}</p>}</div></div>{planned && <span className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--muted-foreground)]">Planned</span>}</article>;
}
