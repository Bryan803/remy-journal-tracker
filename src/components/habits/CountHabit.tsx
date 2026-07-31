'use client';

import { useState, useTransition, useRef } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { PlusIcon, MinusIcon, CheckCircleIcon } from './icons';

interface CountHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  date: Date;
  onUpdate?: () => void;
}

export function CountHabit({
  habit,
  completion,
  date,
  onUpdate,
}: CountHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [optimisticValue, setOptimisticValue] = useState(
    completion?.value ?? 0
  );
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const currentValue = optimisticValue;
  const targetValue = habit.target_value ?? 1;
  const isCompleted = currentValue >= targetValue;
  const percentage = Math.min((currentValue / targetValue) * 100, 100);

  const updateValue = (newValue: number) => {
    const clampedValue = Math.max(0, newValue);
    setOptimisticValue(clampedValue);

    startTransition(async () => {
      try {
        await recordCompletion({
          habitId: habit.id,
          date,
          completed: clampedValue >= targetValue,
          value: clampedValue,
        });
        onUpdate?.();
      } catch (error) {
        setOptimisticValue(currentValue);
        console.error('Failed to update count:', error);
      }
    });
  };

  const handleIncrement = () => updateValue(currentValue + 1);
  const handleDecrement = () => updateValue(currentValue - 1);

  const handleLongPressStart = () => {
    longPressTimer.current = setTimeout(() => {
      updateValue(currentValue + 5);
    }, 500);
  };

  const handleLongPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  return (
    <div
      data-testid={`habit-count-${habit.id}`}
      className={`p-4 rounded-lg border transition-all ${
        isCompleted
          ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
          : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            {habit.categories && (
              <span
                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                style={{ backgroundColor: habit.categories.color }}
              />
            )}
            <span className="font-medium text-gray-900 dark:text-white truncate">
              {habit.name}
            </span>
            {isCompleted && (
              <CheckCircleIcon className="w-5 h-5 text-green-600 dark:text-green-500 flex-shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-lg font-semibold text-gray-900 dark:text-white">
              {currentValue}
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              / {targetValue} {habit.target_unit ?? ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleDecrement}
            disabled={isPending || currentValue <= 0}
            className="p-2 rounded-full bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Decrease count"
          >
            <MinusIcon className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <button
            onClick={handleIncrement}
            onMouseDown={handleLongPressStart}
            onMouseUp={handleLongPressEnd}
            onMouseLeave={handleLongPressEnd}
            onTouchStart={handleLongPressStart}
            onTouchEnd={handleLongPressEnd}
            disabled={isPending}
            className="p-2 rounded-full bg-green-100 dark:bg-green-900/30 hover:bg-green-200 dark:hover:bg-green-900/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Increase count (hold for +5)"
          >
            <PlusIcon className="w-5 h-5 text-green-700 dark:text-green-400" />
          </button>
        </div>
      </div>

      <div className="mt-3 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
        <div
          className="h-full bg-green-500 transition-all duration-300"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
