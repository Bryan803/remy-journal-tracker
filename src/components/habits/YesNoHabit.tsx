'use client';

import { useState, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { CheckCircleIcon, CircleIcon } from './icons';

interface YesNoHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  date: Date;
  onUpdate?: () => void;
}

export function YesNoHabit({
  habit,
  completion,
  date,
  onUpdate,
}: YesNoHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [optimisticCompleted, setOptimisticCompleted] = useState(
    completion?.completed ?? false
  );
  const isCompleted = optimisticCompleted;

  const handleToggle = () => {
    const newCompleted = !isCompleted;
    setOptimisticCompleted(newCompleted);

    startTransition(async () => {
      try {
        await recordCompletion({
          habitId: habit.id,
          date,
          completed: newCompleted,
        });
        onUpdate?.();
      } catch (error) {
        setOptimisticCompleted(!newCompleted);
        console.error('Failed to toggle habit:', error);
      }
    });
  };

  return (
    <div
      data-testid={`habit-yesno-${habit.id}`}
      className={`flex items-center gap-3 p-4 rounded-lg border transition-all ${
        isCompleted
          ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
          : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <button
        onClick={handleToggle}
        disabled={isPending}
        className="flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-green-500 rounded-full"
        aria-label={isCompleted ? 'Mark as incomplete' : 'Mark as complete'}
      >
        {isCompleted ? (
          <CheckCircleIcon className="w-7 h-7 text-green-600 dark:text-green-500" />
        ) : (
          <CircleIcon className="w-7 h-7 text-gray-400 dark:text-gray-500" />
        )}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {habit.categories && (
            <span
              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: habit.categories.color }}
            />
          )}
          <span
            className={`font-medium truncate ${
              isCompleted
                ? 'line-through text-gray-500 dark:text-gray-400'
                : 'text-gray-900 dark:text-white'
            }`}
          >
            {habit.name}
          </span>
        </div>
        {habit.description && (
          <p className="text-sm text-gray-500 dark:text-gray-400 truncate mt-0.5">
            {habit.description}
          </p>
        )}
      </div>
    </div>
  );
}
