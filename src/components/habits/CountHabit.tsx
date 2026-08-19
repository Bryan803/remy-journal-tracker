'use client';

import { useEffect, useState, useRef } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { PlusIcon, MinusIcon, CheckCircleIcon } from './icons';

interface CountHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
}

export function CountHabit({
  habit,
  completion,
  dateKey,
  onUpdate,
}: CountHabitProps) {
  const [optimisticValue, setOptimisticValue] = useState(
    completion?.value ?? 0
  );
  const [isPending, setIsPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const confirmedValue = useRef(completion?.value ?? 0);
  const desiredValue = useRef(completion?.value ?? 0);
  const saving = useRef(false);
  const failedValue = useRef<number | null>(null);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const currentValue = optimisticValue;
  const targetValue = habit.target_value ?? 1;
  const isCompleted = currentValue >= targetValue;
  const percentage = Math.min((currentValue / targetValue) * 100, 100);

  useEffect(() => {
    if (saving.current) return;
    const next = completion?.value ?? 0;
    confirmedValue.current = next;
    desiredValue.current = next;
    setOptimisticValue(next);
  }, [completion]);

  const flush = async () => {
    if (saving.current) return;
    saving.current = true;
    setIsPending(true);
    while (desiredValue.current !== confirmedValue.current) {
      const valueToSave = desiredValue.current;
      const result = await recordCompletion({
        habitId: habit.id,
        dateKey,
        completed: valueToSave >= targetValue,
        value: valueToSave,
      });
      if (result.error || !result.data) {
        console.error('Failed to update count:', result.error);
        failedValue.current = valueToSave;
        desiredValue.current = confirmedValue.current;
        setOptimisticValue(confirmedValue.current);
        setSaveError(true);
        break;
      }
      confirmedValue.current = valueToSave;
      failedValue.current = null;
      onUpdate?.(result.data as HabitCompletion);
    }
    saving.current = false;
    setIsPending(false);
  };

  const updateValue = (newValue: number) => {
    const clampedValue = Math.max(0, newValue);
    desiredValue.current = clampedValue;
    setOptimisticValue(clampedValue);
    setSaveError(false);
    void flush();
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
      className={`rounded-2xl border p-4 transition-all ${
        isCompleted
          ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]'
          : 'border-[var(--border)] bg-[var(--card)]'
      }`}
      aria-busy={isPending || undefined}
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
            <span className="truncate font-medium text-[var(--card-foreground)]">
              {habit.name}
            </span>
            {isCompleted && (
              <CheckCircleIcon className="h-5 w-5 shrink-0 text-[#4f8a65] dark:text-[#9bc7a9]" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-lg font-semibold text-[var(--card-foreground)]">
              {currentValue}
            </span>
            <span className="text-[var(--muted-foreground)]">
              / {targetValue} {habit.target_unit ?? ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleDecrement}
            disabled={currentValue <= 0}
            className="interaction-target h-11 w-11 rounded-full bg-[var(--secondary)] p-2 transition-colors hover:bg-[#ded8cb] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-[#445047]"
            aria-label="Decrease count"
          >
            <MinusIcon className="h-5 w-5 text-[var(--muted-foreground)]" />
          </button>
          <button
            onClick={handleIncrement}
            onMouseDown={handleLongPressStart}
            onMouseUp={handleLongPressEnd}
            onMouseLeave={handleLongPressEnd}
            onTouchStart={handleLongPressStart}
            onTouchEnd={handleLongPressEnd}
            className="interaction-target h-11 w-11 rounded-full bg-[#e3eee5] p-2 transition-colors hover:bg-[#d4e7d8] dark:bg-[#314a3a] dark:hover:bg-[#3c5c48]"
            aria-label="Increase count (hold for +5)"
          >
            <PlusIcon className="h-5 w-5 text-[#477760] dark:text-[#b8d8c1]" />
          </button>
        </div>
      </div>
      {saveError && (
        <p role="alert" className="mt-2 text-sm text-[#a33f3f] dark:text-[#f0aaaa]">
          Count was restored because it could not be saved.{' '}
          <button type="button" className="font-semibold underline" onClick={() => updateValue(failedValue.current ?? confirmedValue.current)}>Retry</button>
        </p>
      )}

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e3e1d9] dark:bg-[#3c473e]">
        <div
          className="h-full bg-[#6c9a7d] transition-all duration-300"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
