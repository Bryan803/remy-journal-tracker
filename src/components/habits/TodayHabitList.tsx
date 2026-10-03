'use client';

import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { getHabitsDueOnDate, getWeeklyQuotaProgress, isHabitAvailableOnDate } from '@/lib/habits/scheduling';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { YesNoHabit } from './YesNoHabit';
import { TrackerHabit } from './TrackerHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { TimeHabit } from './TimeHabit';
import { InputHabit } from './InputHabit';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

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
}

export function TodayHabitList({ habits, completions, dateKey, todayKey, timeZone, userId, onUpdate, heading = "Today's Habits" }: TodayHabitListProps) {
  const [localCompletions, setLocalCompletions] = useState(completions);
  const dueHabits = useMemo(() => getHabitsDueOnDate(habits, dateKey, timeZone) as HabitWithCategory[], [habits, dateKey, timeZone]);
  const weeklyHabits = useMemo(() => habits.filter((habit) => habit.schedule_type === 'times_per_week' && isHabitAvailableOnDate(habit, dateKey, timeZone)) as HabitWithCategory[], [habits, dateKey, timeZone]);
  const completionMap = useMemo(() => new Map(localCompletions.filter((item) => item.completed_date === dateKey).map((item) => [item.habit_id, item])), [localCompletions, dateKey]);
  const planningOnly = Boolean(todayKey && dateKey > todayKey);
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; color: string; habits: HabitWithCategory[] }>();
    for (const habit of [...dueHabits, ...weeklyHabits]) {
      const key = habit.category_id ?? 'uncategorized';
      const group = map.get(key) ?? { name: habit.categories?.name ?? 'Uncategorized', color: habit.categories?.color ?? '#8a877e', habits: [] };
      if (!group.habits.some((item) => item.id === habit.id)) group.habits.push(habit);
      map.set(key, group);
    }
    return [...map.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  }, [dueHabits, weeklyHabits]);

  const update = (completion?: HabitCompletion) => updateCompletion(completion, setLocalCompletions, onUpdate);
  const renderHabit = (habit: HabitWithCategory) => {
    const key = `${habit.id}:${dateKey}`;
    if (planningOnly) return <PlannedHabit key={key} habit={habit} />;
    const completion = completionMap.get(habit.id) ?? null;
    const props = { habit, completion, dateKey, onUpdate: update };
    let control;
    switch (habit.type) {
      case 'yes_no': control = <YesNoHabit {...props} />; break;
      case 'tracker': control = <TrackerHabit {...props} />; break;
      case 'count': control = <CountHabit {...props} />; break;
      case 'timed': control = <TimedHabit {...props} />; break;
      case 'time': control = <TimeHabit {...props} />; break;
      case 'input': control = <InputHabit {...props} userId={userId} />; break;
    }
    return <div key={key} className="space-y-2">{control}{habit.type !== 'input' && <HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={update} />}</div>;
  };

  if (groups.length === 0) return <div data-testid="today-habits" className="py-8 text-center text-[var(--muted-foreground)]"><p>No habits scheduled for this day.</p><p className="mt-1 text-sm">Add some habits to get started.</p></div>;

  return <div data-testid="today-habits" className="space-y-3">
    <h2 className="sr-only">{heading}</h2>
    {planningOnly && <p className="rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">Future habits are shown for planning. Results can be recorded on or after the scheduled day.</p>}
    {groups.map(([key, group]) => {
      const daily = group.habits.filter((habit) => habit.schedule_type !== 'times_per_week');
      const weekly = group.habits.filter((habit) => habit.schedule_type === 'times_per_week');
      const dailyComplete = daily.filter((habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id))).length;
      const weeklyProgress = weekly.flatMap((habit) => {
        const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone);
        return progress ? [progress] : [];
      });
      const weeklyDone = weeklyProgress.reduce((sum, item) => sum + item.completed, 0);
      const weeklyTarget = weeklyProgress.reduce((sum, item) => sum + item.target, 0);
      const incomplete = daily.filter((habit) => !isHabitCompletionComplete(habit, completionMap.get(habit.id)));
      const completed = daily.filter((habit) => isHabitCompletionComplete(habit, completionMap.get(habit.id)));
      return <details key={key} className="group rounded-2xl border border-[var(--border)] bg-[var(--card)]">
        <summary className="interaction-target flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
          <span className="min-w-0 flex-1 truncate font-semibold">{group.name}</span>
          <span className="shrink-0 text-right text-xs font-medium text-[var(--muted-foreground)]">{daily.length ? `${dailyComplete}/${daily.length} today` : ''}{daily.length && weeklyTarget ? ' · ' : ''}{weeklyTarget ? `${weeklyDone}/${weeklyTarget} this week` : ''}</span>
          <span aria-hidden="true" className="text-[var(--muted-foreground)] transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="space-y-3 border-t border-[var(--border)] p-3">
          {incomplete.map(renderHabit)}
          {completed.length > 0 && <><div className="flex items-center gap-2 pt-1"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Completed today</span><span className="h-px flex-1 bg-[var(--border)]" /></div>{completed.map(renderHabit)}</>}
          {weekly.length > 0 && <><div className="flex items-center gap-2 pt-1"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Weekly quota</span><span className="h-px flex-1 bg-[var(--border)]" /></div>{weekly.map((habit) => {
            const progress = getWeeklyQuotaProgress(habit, localCompletions, dateKey, timeZone)!;
            return <div key={`weekly:${habit.id}`}><p className="mb-1.5 px-1 text-xs font-medium text-[var(--muted-foreground)]">{progress.completed}/{progress.target} this week</p>{renderHabit(habit)}</div>;
          })}</>}
        </div>
      </details>;
    })}
  </div>;
}

function PlannedHabit({ habit }: { habit: HabitWithCategory }) {
  return <article className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4"><div className="flex items-center gap-2">{habit.categories && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}<p className="min-w-0 flex-1 truncate font-medium">{habit.name}</p><span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--muted-foreground)]">Planned</span></div>{habit.description && <p className="mt-1 text-sm text-[var(--muted-foreground)]">{habit.description}</p>}</article>;
}

function updateCompletion(completion: HabitCompletion | undefined, setCompletions: Dispatch<SetStateAction<HabitCompletion[]>>, onUpdate?: (completion?: HabitCompletion) => void) {
  if (completion) setCompletions((items) => [...items.filter((item) => item.id !== completion.id && !(item.habit_id === completion.habit_id && item.completed_date === completion.completed_date)), completion]);
  onUpdate?.(completion);
}
