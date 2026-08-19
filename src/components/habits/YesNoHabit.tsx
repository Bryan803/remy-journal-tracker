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
      className="min-w-0"
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-label={isCompleted ? 'Mark as incomplete' : 'Mark as complete'}
        aria-busy={isPending || undefined}
        className={`interaction-target flex min-h-20 w-full items-center gap-3 rounded-2xl border p-4 text-left transition-[background-color,border-color,box-shadow,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8fb2a0] ${
        isCompleted
          ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]'
          : 'border-[var(--border)] bg-[var(--card)]'
      }`}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
          {isCompleted ? (
            <CheckCircleIcon className="h-7 w-7 text-[#4f8a65] dark:text-[#9bc7a9]" />
          ) : (
            <CircleIcon className="h-7 w-7 text-[#b1bcb1] dark:text-[#718275]" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {habit.categories && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}
            <span className={`truncate font-medium ${isCompleted ? 'line-through text-[#7b8b7d] dark:text-[#9cac9e]' : 'text-[var(--card-foreground)]'}`}>{habit.name}</span>
          </span>
          {habit.description && <span className="mt-0.5 block truncate text-sm text-[var(--muted-foreground)]">{habit.description}</span>}
        </span>
        {isPending && <span className="sr-only">Saving</span>}
      </button>
      {saveError && <p role="alert" className="text-sm text-[#a33f3f] dark:text-[#f0aaaa]">Could not save. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={() => failed.current !== null && setCompleted(failed.current)}>Retry</button></p>}
    </div>
  );
}
