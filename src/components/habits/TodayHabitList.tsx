'use client';

import { useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { getHabitsDueOnDate, getWeeklyQuotaProgress, isHabitAvailableOnDate } from '@/lib/habits/scheduling';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { habitDaysLate } from '@/lib/habits/lateness';
import { dateKeyFromTimestamp } from '@/lib/calendar-date';
import { LateBadge } from '@/components/ui';
import { YesNoHabit } from './YesNoHabit';
import { TrackerHabit } from './TrackerHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { TimeHabit } from './TimeHabit';
import { InputHabit } from './InputHabit';

type HabitWithCategory = Habit & { categories?: Category | null };

interface TodayHabitListProps {
  habits: HabitWithCategory[];
  completions: HabitCompletion[];
  dateKey: string;
  todayKey?: string;
  timeZone: string;
  userId: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  heading?: string;
  /**
   * Completions from habitLatenessHistoryStart(todayKey) through todayKey for these habits. When given and the
   * viewed date is today, late habits show a LateBadge; omit it where that history is not loaded.
   */
  lateHistory?: HabitCompletion[];
  /**
   * Break day keys. On a break day habits are paused: a short line replaces late badges and the list stays open for
   * optional logging. Earlier break days never count toward late badges; all-break weeks read "On break".
   */
  breakDays?: readonly string[];
}

export const BREAK_PAUSED_LINE = 'Habits are paused while you’re away.';

export function TodayHabitList({ habits, completions, dateKey, todayKey, timeZone, userId, onUpdate, heading = "Today's Habits", lateHistory, breakDays }: TodayHabitListProps) {
  const [localCompletions, setLocalCompletions] = useState(completions);
  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const onBreak = breakSet.has(dateKey);
  const dueHabits = useMemo(() => getHabitsDueOnDate(habits, dateKey, timeZone) as HabitWithCategory[], [habits, dateKey, timeZone]);
  const weeklyHabits = useMemo(() => habits.filter((habit) => habit.schedule_type === 'times_per_week' && isHabitAvailableOnDate(habit, dateKey, timeZone)) as HabitWithCategory[], [habits, dateKey, timeZone]);
  const completionMap = useMemo(() => new Map(localCompletions.filter((item) => item.completed_date === dateKey).map((item) => [item.habit_id, item])), [localCompletions, dateKey]);
  const planningOnly = Boolean(todayKey && dateKey > todayKey);
  const lateDaysByHabit = useMemo(() => {
    const result = new Map<string, number>();
    if (!lateHistory || !todayKey || dateKey !== todayKey || onBreak) return result;
    // Entries edited on this screen replace the loaded history for the same habit and date.
    const localKeys = new Set(localCompletions.map((item) => `${item.habit_id}:${item.completed_date}`));
    const merged = [...lateHistory.filter((item) => !localKeys.has(`${item.habit_id}:${item.completed_date}`)), ...localCompletions];
    for (const habit of habits) {
      const days = habitDaysLate(habit, merged, todayKey, timeZone, dateKeyFromTimestamp(habit.created_at, timeZone), breakSet);
      if (days > 0) result.set(habit.id, days);
    }
    return result;
  }, [lateHistory, localCompletions, habits, dateKey, todayKey, timeZone, onBreak, breakSet]);
  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; color: string; habits: HabitWithCategory[] }>();
    for (const habit of [...dueHabits, ...weeklyHabits]) {
      const key = habit.category_id ?? 'uncategorized';
      const group = map.get(key) ?? { id: key, name: habit.categories?.name ?? 'Uncategorized', color: habit.categories?.color ?? 'var(--muted-foreground)', habits: [] };
      if (!group.habits.some((item) => item.id === habit.id)) group.habits.push(habit);
      map.set(key, group);
    }
    return [...map.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  }, [dueHabits, weeklyHabits]);

  // Groups open by default when the day is light to read at a glance (≤2 groups or ≤8 due habits);
  // a denser day starts collapsed. Either way, each group's open/closed state is remembered per
  // category id in localStorage.
  const dueCount = dueHabits.length + weeklyHabits.length;
  const defaultOpen = groups.length <= 2 || dueCount <= 8;

  const update = (completion?: HabitCompletion) => updateCompletion(completion, setLocalCompletions, onUpdate);
  const renderHabit = (habit: HabitWithCategory) => {
    const key = `${habit.id}:${dateKey}`;
    if (planningOnly) return <PlannedHabit key={key} habit={habit} />;
    const completion = completionMap.get(habit.id) ?? null;
    const props = { habit, completion, dateKey, onUpdate: update, flat: true as const };
    let control;
    switch (habit.type) {
      case 'yes_no': control = <YesNoHabit {...props} />; break;
      case 'tracker': control = <TrackerHabit {...props} />; break;
      case 'count': control = <CountHabit {...props} />; break;
      case 'timed': control = <TimedHabit {...props} />; break;
      case 'time': control = <TimeHabit {...props} />; break;
      case 'input': control = <InputHabit {...props} userId={userId} />; break;
    }
    const lateDays = lateDaysByHabit.get(habit.id) ?? 0;
    return <div key={key} data-habit-row={habit.id}>{lateDays > 0 && <div className="flex flex-wrap px-2 pt-1"><LateBadge days={lateDays} /></div>}{control}</div>;
  };

  const pausedLine = <p className="mb-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">{BREAK_PAUSED_LINE}</p>;
  if (groups.length === 0) return onBreak
    ? <div data-testid="today-habits">{pausedLine}</div>
    : <div data-testid="today-habits" className="py-8 text-center text-[var(--muted-foreground)]"><p>No habits scheduled for this day.</p><p className="mt-1 text-sm">Add some habits to get started.</p></div>;

  return <div data-testid="today-habits">
    <h2 className="sr-only">{heading}</h2>
    {onBreak ? pausedLine : planningOnly && <p className="mb-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">Future habits are shown for planning. Results can be recorded on or after the scheduled day.</p>}
    {groups.map(([key, group]) => {
      const daily = group.habits.filter((habit) => habit.schedule_type !== 'times_per_week');
      const weekly = group.habits.filter((habit) => habit.schedule_type === 'times_per_week');
      const dailyComplete = daily.filter((habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id))).length;
      const weeklyProgress = weekly.flatMap((habit) => {
        const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone, breakSet);
        return progress && !progress.isBreakWeek ? [progress] : [];
      });
      const weeklyDone = weeklyProgress.reduce((sum, item) => sum + item.completed, 0);
      const weeklyTarget = weeklyProgress.reduce((sum, item) => sum + item.target, 0);
      const incomplete = daily.filter((habit) => !isHabitCompletionComplete(habit, completionMap.get(habit.id)));
      const completed = daily.filter((habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id)));
      const dailyById = new Map(daily.map((habit) => [habit.id, habit]));
      const dailyCount = onBreak ? 'Paused today' : `${dailyComplete} of ${daily.length} today`;
      const count = `${daily.length ? dailyCount : ''}${daily.length && weeklyTarget ? ' · ' : ''}${weeklyTarget ? `${weeklyDone} of ${weeklyTarget} this week` : ''}`;
      return <HabitGroup key={key} id={group.id} name={group.name} color={group.color} count={count} defaultOpen={defaultOpen} dailyOrder={[...incomplete, ...completed].map((habit) => habit.id)} renderDaily={(id) => renderHabit(dailyById.get(id)!)}>
        {weekly.length > 0 && <><div className="flex items-center gap-2 pt-2"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Weekly quota</span><span className="h-px flex-1 bg-[var(--border)]" /></div>{weekly.map((habit) => {
          const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone, breakSet)!;
          return <div key={`weekly:${habit.id}`}><p className="mb-1 px-1 text-xs font-medium text-[var(--muted-foreground)] tabular-nums">{progress.isBreakWeek ? 'On break this week' : `${progress.completed} / ${progress.target} this week`}</p>{renderHabit(habit)}</div>;
        })}</>}
      </HabitGroup>;
    })}
  </div>;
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
    <button type="button" onClick={toggle} aria-expanded={open} aria-controls={panelId} className="interaction-target flex min-h-11 w-full items-center gap-2.5 px-1 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] rounded-lg">
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
      {count && <span className="shrink-0 text-xs text-[var(--muted-foreground)] tabular-nums">{count}</span>}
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

function PlannedHabit({ habit }: { habit: HabitWithCategory }) {
  return <article className="flex items-center gap-2 rounded-xl px-2 py-3"><div className="flex min-w-0 flex-1 items-center gap-2">{habit.categories && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}<div className="min-w-0"><p className="min-w-0 truncate font-medium">{habit.name}</p>{habit.description && <p className="truncate text-sm text-[var(--muted-foreground)]">{habit.description}</p>}</div></div><span className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--muted-foreground)]">Planned</span></article>;
}

function updateCompletion(completion: HabitCompletion | undefined, setCompletions: Dispatch<SetStateAction<HabitCompletion[]>>, onUpdate?: (completion?: HabitCompletion) => void) {
  if (completion) setCompletions((items) => [...items.filter((item) => item.id !== completion.id && !(item.habit_id === completion.habit_id && item.completed_date === completion.completed_date)), completion]);
  onUpdate?.(completion);
}
