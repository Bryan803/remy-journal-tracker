'use client';

import { useEffect, useRef, useState } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { CheckCircleIcon, CircleIcon } from './icons';

interface YesNoHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
}

export function YesNoHabit({
  habit,
  completion,
  dateKey,
  onUpdate,
}: YesNoHabitProps) {
  const [isPending, setIsPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [optimisticCompleted, setOptimisticCompleted] = useState(
    completion?.completed ?? false
  );
  const confirmed = useRef(completion?.completed ?? false);
  const desired = useRef(completion?.completed ?? false);
  const failed = useRef<boolean | null>(null);
  const saving = useRef(false);
  const isCompleted = optimisticCompleted;

  useEffect(() => {
    if (saving.current) return;
    const next = completion?.completed ?? false;
    confirmed.current = next;
    desired.current = next;
    setOptimisticCompleted(next);
  }, [completion]);

  const flush = async () => {
    if (saving.current) return;
    saving.current = true;
    setIsPending(true);
    while (desired.current !== confirmed.current) {
      const completedToSave = desired.current;
      const result = await recordCompletion({ habitId: habit.id, dateKey, completed: completedToSave });
      if (result.error || !result.data) {
        failed.current = completedToSave;
        desired.current = confirmed.current;
        setOptimisticCompleted(confirmed.current);
        setSaveError(true);
        console.error('Failed to toggle habit:', result.error);
        break;
      }
      confirmed.current = completedToSave;
      failed.current = null;
      onUpdate?.(result.data as HabitCompletion);
    }
    saving.current = false;
    setIsPending(false);
  };

  const setCompleted = (next: boolean) => {
    desired.current = next;
    setOptimisticCompleted(next);
    setSaveError(false);
    void flush();
  };

  const handleToggle = () => setCompleted(!desired.current);

  return (
    <div
      data-testid={`habit-yesno-${habit.id}`}
      className={`flex items-center gap-3 rounded-2xl border p-4 transition-all ${
        isCompleted
          ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]'
          : 'border-[var(--border)] bg-[var(--card)]'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <button
        onClick={handleToggle}
        className="interaction-target h-11 w-11 shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#8fb2a0]"
        aria-label={isCompleted ? 'Mark as incomplete' : 'Mark as complete'}
      >
        {isCompleted ? (
          <CheckCircleIcon className="h-7 w-7 text-[#4f8a65] dark:text-[#9bc7a9]" />
        ) : (
          <CircleIcon className="h-7 w-7 text-[#b1bcb1] dark:text-[#718275]" />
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
                ? 'line-through text-[#7b8b7d] dark:text-[#9cac9e]'
                : 'text-[var(--card-foreground)]'
            }`}
          >
            {habit.name}
          </span>
        </div>
        {habit.description && (
          <p className="mt-0.5 truncate text-sm text-[var(--muted-foreground)]">
            {habit.description}
          </p>
        )}
      </div>
      {saveError && <p role="alert" className="text-sm text-[#a33f3f] dark:text-[#f0aaaa]">Could not save. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={() => failed.current !== null && setCompleted(failed.current)}>Retry</button></p>}
    </div>
  );
}
