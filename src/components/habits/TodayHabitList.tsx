'use client';

import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { getHabitsDueOnDate } from '@/lib/habits/scheduling';
import { YesNoHabit } from './YesNoHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { TimeHabit } from './TimeHabit';
import { InputHabit } from './InputHabit';
import { isHabitCompletionComplete } from '@/lib/habits/status';

type HabitWithCategory = Habit & { categories?: Category | null };

interface TodayHabitListProps {
  habits: HabitWithCategory[];
  completions: HabitCompletion[];
  dateKey: string;
  timeZone: string;
  userId: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  heading?: string;
}

export function TodayHabitList({
  habits,
  completions,
  dateKey,
  timeZone,
  userId,
  onUpdate,
  heading = "Today's Habits",
}: TodayHabitListProps) {
  const [localCompletions, setLocalCompletions] = useState(completions);
  const dueHabits = useMemo(
    () => getHabitsDueOnDate(habits, dateKey, timeZone),
    [habits, dateKey, timeZone]
  );

  const { incompleteHabits, completedHabits, completionMap } = useMemo(() => {
    const map = new Map<string, HabitCompletion>();

    localCompletions.forEach((c) => {
      if (c.completed_date === dateKey) {
        map.set(c.habit_id, c);
      }
    });

    const incomplete: HabitWithCategory[] = [];
    const completed: HabitWithCategory[] = [];

    dueHabits.forEach((habit) => {
      if (isHabitCompletionComplete(habit, map.get(habit.id))) {
        completed.push(habit);
      } else {
        incomplete.push(habit);
      }
    });

    const sortByCategory = (a: HabitWithCategory, b: HabitWithCategory) => {
      const catA = a.categories?.name ?? '';
      const catB = b.categories?.name ?? '';
      if (catA !== catB) return catA.localeCompare(catB);
      return a.name.localeCompare(b.name);
    };

    incomplete.sort(sortByCategory);
    completed.sort(sortByCategory);

    return {
      incompleteHabits: incomplete,
      completedHabits: completed,
      completionMap: map,
    };
  }, [dueHabits, localCompletions, dateKey]);

  const totalDue = dueHabits.length;
  const totalCompleted = completedHabits.length;

  const renderHabit = (habit: HabitWithCategory) => {
    const completion = completionMap.get(habit.id) ?? null;

    switch (habit.type) {
      case 'yes_no':
        return (
          <YesNoHabit
            key={`${habit.id}:${dateKey}`}
            habit={habit}
            completion={completion}
            dateKey={dateKey}
            onUpdate={(updated) => updateCompletion(updated, setLocalCompletions, onUpdate)}
          />
        );
      case 'count':
        return (
          <CountHabit
            key={`${habit.id}:${dateKey}`}
            habit={habit}
            completion={completion}
            dateKey={dateKey}
            onUpdate={(updated) => updateCompletion(updated, setLocalCompletions, onUpdate)}
          />
        );
      case 'timed':
        return (
          <TimedHabit
            key={`${habit.id}:${dateKey}`}
            habit={habit}
            completion={completion}
            dateKey={dateKey}
            onUpdate={(updated) => updateCompletion(updated, setLocalCompletions, onUpdate)}
          />
        );
      case 'time':
        return (
          <TimeHabit
            key={`${habit.id}:${dateKey}`}
            habit={habit}
            completion={completion}
            dateKey={dateKey}
            onUpdate={(updated) => updateCompletion(updated, setLocalCompletions, onUpdate)}
          />
        );
      case 'input':
        return (
          <InputHabit
            key={`${habit.id}:${dateKey}`}
            habit={habit}
            completion={completion}
            dateKey={dateKey}
            userId={userId}
            onUpdate={(updated) => updateCompletion(updated, setLocalCompletions, onUpdate)}
          />
        );
      default:
        return null;
    }
  };

  if (dueHabits.length === 0) {
    return (
      <div
        data-testid="today-habits"
        className="py-8 text-center text-[var(--muted-foreground)]"
      >
            <p>No habits scheduled for this day.</p>
        <p className="text-sm mt-1">Add some habits to get started!</p>
      </div>
    );
  }

  return (
    <div data-testid="today-habits" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[var(--card-foreground)]">
          {heading}
        </h2>
        <span className="text-sm text-[var(--muted-foreground)]">
          {totalCompleted}/{totalDue} done
        </span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-[var(--secondary)]">
        <div
          className="h-full bg-[var(--success)] transition-all duration-300"
          style={{
            width: `${totalDue > 0 ? (totalCompleted / totalDue) * 100 : 0}%`,
          }}
        />
      </div>

      {incompleteHabits.length > 0 && (
        <div className="space-y-3">{incompleteHabits.map(renderHabit)}</div>
      )}

      {completedHabits.length > 0 && (
        <div className="space-y-3">
          {incompleteHabits.length > 0 && (
            <div className="flex items-center gap-2 pt-2">
              <div className="h-px flex-1 bg-[var(--border)]" />
              <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                Completed
              </span>
              <div className="h-px flex-1 bg-[var(--border)]" />
            </div>
          )}
          {completedHabits.map(renderHabit)}
        </div>
      )}
    </div>
  );
}

function updateCompletion(
  completion: HabitCompletion | undefined,
  setCompletions: Dispatch<SetStateAction<HabitCompletion[]>>,
  onUpdate?: (completion?: HabitCompletion) => void
) {
  if (completion) {
    setCompletions((items) => [
      ...items.filter((item) => item.id !== completion.id && !(item.habit_id === completion.habit_id && item.completed_date === completion.completed_date)),
      completion,
    ]);
  }
  onUpdate?.(completion);
}
