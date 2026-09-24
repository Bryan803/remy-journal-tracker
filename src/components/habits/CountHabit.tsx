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
  const [draftValue, setDraftValue] = useState(String(completion?.value ?? 0));
  const [delta, setDelta] = useState('');
  const [isPending, setIsPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const confirmedValue = useRef(completion?.value ?? 0);
  const desiredValue = useRef(completion?.value ?? 0);
  const saving = useRef(false);
  const failedValue = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const deltaRef = useRef<HTMLInputElement | null>(null);
  const currentValue = optimisticValue;
  const targetValue = habit.target_value ?? 1;
  const step = habit.increment_step ?? 1;
  const isCompleted = currentValue >= targetValue;
  const percentage = Math.min((currentValue / targetValue) * 100, 100);

  useEffect(() => {
    if (saving.current) return;
    const next = completion?.value ?? 0;
    confirmedValue.current = next;
    desiredValue.current = next;
    setOptimisticValue(next);
    setDraftValue(String(next));
  }, [completion]);

  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setDraftValue(String(optimisticValue));
    }
  }, [optimisticValue]);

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
    const clampedValue = Math.max(0, Math.round(newValue));
    desiredValue.current = clampedValue;
    setOptimisticValue(clampedValue);
    setDraftValue(String(clampedValue));
    setSaveError(false);
    void flush();
  };

  const commitTypedValue = () => {
    const parsedValue = Number(draftValue);
    if (draftValue.trim() === '' || !Number.isFinite(parsedValue)) {
      setDraftValue(String(desiredValue.current));
      return;
    }

    const nextValue = Math.max(0, Math.round(parsedValue));
    if (nextValue === desiredValue.current) {
      setDraftValue(String(nextValue));
      return;
    }
    updateValue(nextValue);
  };

  const applyDelta = (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^[+-]?\d+$/.test(delta)) return;
    const amount = Number(delta);
    if (!Number.isSafeInteger(amount)) return;
    updateValue(desiredValue.current + amount);
    setDelta('');
    deltaRef.current?.focus();
  };

  const handleIncrement = () => updateValue(desiredValue.current + step);
  const handleDecrement = () => updateValue(desiredValue.current - step);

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
      <div className="flex flex-col gap-3">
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
          <div className="mt-2 flex flex-wrap items-end gap-x-2 gap-y-1">
            <label className="grid gap-1" htmlFor={`count-value-${habit.id}`}>
              <span className="text-xs font-medium text-[var(--muted-foreground)]">
                Current
              </span>
              <input
                ref={inputRef}
                id={`count-value-${habit.id}`}
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={draftValue}
                onChange={(event) => setDraftValue(event.target.value)}
                onBlur={commitTypedValue}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  if (event.key === 'Escape') {
                    setDraftValue(String(desiredValue.current));
                    event.currentTarget.blur();
                  }
                }}
                aria-label={`Current ${habit.name} value`}
                aria-describedby={`count-target-${habit.id}`}
                className="h-11 w-24 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-center text-lg font-semibold tabular-nums text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              />
            </label>
            <span
              id={`count-target-${habit.id}`}
              className="pb-2.5 text-[var(--muted-foreground)]"
            >
              / {targetValue} {habit.target_unit ?? ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 self-end">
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
            className="interaction-target h-11 w-11 rounded-full bg-[#e3eee5] p-2 transition-colors hover:bg-[#d4e7d8] dark:bg-[#314a3a] dark:hover:bg-[#3c5c48]"
            aria-label={`Increase count by ${step}`}
          >
            <PlusIcon className="h-5 w-5 text-[#477760] dark:text-[#b8d8c1]" />
          </button>
        </div>
      </div>
      <form onSubmit={applyDelta} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-[var(--muted-foreground)]">Add/Subtract
          <input ref={deltaRef} type="text" inputMode="numeric" value={delta} onChange={(event) => { if (/^[+-]?\d*$/.test(event.target.value)) setDelta(event.target.value); }} aria-label={`Add/Subtract ${habit.name}`} className="h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-base text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" />
        </label>
        <button type="submit" className="h-11 rounded-xl bg-[var(--secondary)] px-4 text-sm font-semibold">Apply</button>
      </form>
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
