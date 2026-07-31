'use client';

import { useMemo } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { getHabitsDueOnDate } from '@/lib/habits/scheduling';
import { YesNoHabit } from './YesNoHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { InputHabit } from './InputHabit';

type HabitWithCategory = Habit & { categories?: Category | null };

interface TodayHabitListProps {
  habits: HabitWithCategory[];
  completions: HabitCompletion[];
  date: Date;
  userId: string;
  onUpdate?: () => void;
}

export function TodayHabitList({
  habits,
  completions,
  date,
  userId,
  onUpdate,
}: TodayHabitListProps) {
  const dueHabits = useMemo(
    () => getHabitsDueOnDate(habits, date),
    [habits, date]
  );

  const { incompleteHabits, completedHabits, completionMap } = useMemo(() => {
    const dateStr = date.toISOString().split('T')[0];
    const map = new Map<string, HabitCompletion>();

    completions.forEach((c) => {
      if (c.completed_date === dateStr) {
        map.set(c.habit_id, c);
      }
    });

    const isHabitComplete = (habit: Habit) => {
      const completion = map.get(habit.id);
      if (!completion) return false;

      switch (habit.type) {
        case 'yes_no':
          return completion.completed;
        case 'count':
          return (completion.value ?? 0) >= (habit.target_value ?? 1);
        case 'timed':
          return (completion.value ?? 0) >= (habit.target_value ?? 0);
        case 'input':
          return !!(completion.input_text || completion.input_image_url);
        default:
          return completion.completed;
      }
    };

    const incomplete: HabitWithCategory[] = [];
    const completed: HabitWithCategory[] = [];

    dueHabits.forEach((habit) => {
      if (isHabitComplete(habit)) {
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
  }, [dueHabits, completions, date]);

  const totalDue = dueHabits.length;
  const totalCompleted = completedHabits.length;

  const renderHabit = (habit: HabitWithCategory) => {
    const completion = completionMap.get(habit.id) ?? null;

    switch (habit.type) {
      case 'yes_no':
        return (
          <YesNoHabit
            key={habit.id}
            habit={habit}
            completion={completion}
            date={date}
            onUpdate={onUpdate}
          />
        );
      case 'count':
        return (
          <CountHabit
            key={habit.id}
            habit={habit}
            completion={completion}
            date={date}
            onUpdate={onUpdate}
          />
        );
      case 'timed':
        return (
          <TimedHabit
            key={habit.id}
            habit={habit}
            completion={completion}
            date={date}
            onUpdate={onUpdate}
          />
        );
      case 'input':
        return (
          <InputHabit
            key={habit.id}
            habit={habit}
            completion={completion}
            date={date}
            userId={userId}
            onUpdate={onUpdate}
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
        className="text-center py-8 text-gray-500 dark:text-gray-400"
      >
        <p>No habits scheduled for today.</p>
        <p className="text-sm mt-1">Add some habits to get started!</p>
      </div>
    );
  }

  return (
    <div data-testid="today-habits" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          Today&apos;s Habits
        </h2>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {totalCompleted}/{totalDue} done
        </span>
      </div>

      <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
        <div
          className="h-full bg-green-500 transition-all duration-300"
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
              <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
              <span className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                Completed
              </span>
              <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
            </div>
          )}
          {completedHabits.map(renderHabit)}
        </div>
      )}
    </div>
  );
}
