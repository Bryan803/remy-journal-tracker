'use client';

import { useEffect, useState, useRef } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { NumberStepper } from '@/components/ui/NumberStepper';
import { StatusMark } from '@/components/ui/StatusMark';
import { EntryCardHeader } from '@/components/entry-notes/EntryCardHeader';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

interface CountHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
}

export function CountHabit({ habit, completion, dateKey, onUpdate, flat = false }: CountHabitProps) {
  const [optimisticValue, setOptimisticValue] = useState(completion?.value ?? 0);
  const [isPending, setIsPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const confirmedValue = useRef(completion?.value ?? 0);
  const desiredValue = useRef(completion?.value ?? 0);
  const saving = useRef(false);
  const failedValue = useRef<number | null>(null);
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
  }, [completion]);

  const flush = async () => {
    if (saving.current) return;
    saving.current = true;
    setIsPending(true);
    while (desiredValue.current !== confirmedValue.current) {
      const valueToSave = desiredValue.current;
      const result = await recordCompletion({ habitId: habit.id, dateKey, completed: valueToSave >= targetValue, value: valueToSave });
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
    const clampedValue = Math.max(0, Math.round(newValue * 100) / 100);
    desiredValue.current = clampedValue;
    setOptimisticValue(clampedValue);
    setSaveError(false);
    void flush();
  };

  return (
    <div
      data-testid={`habit-count-${habit.id}`}
      className={`transition-all ${
        flat
          ? `rounded-2xl border p-3 ${isCompleted ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}`
          : `rounded-2xl border p-4 ${isCompleted ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)] bg-[var(--card)]'}`
      }`}
      aria-busy={isPending || undefined}
    >
      <EntryCardHeader
        status={<StatusMark done={isCompleted} />}
        title={
          <span className="flex min-w-0 items-center gap-2">
            {habit.categories && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}
            <span className={`truncate ${isCompleted ? 'text-[var(--done-muted-foreground)]' : ''}`}>{habit.name}</span>
          </span>
        }
        trailing={
          <NumberStepper
            value={currentValue}
            step={step}
            label={`${currentValue} / ${targetValue}${habit.target_unit ? ` ${habit.target_unit}` : ''}`}
            ariaLabel={`${habit.name} count`}
            clearOnEnter
            onCommit={updateValue}
          />
        }
      />

      {saveError && (
        <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
          Count was restored because it could not be saved.{' '}
          <button type="button" className="font-semibold underline" onClick={() => updateValue(failedValue.current ?? confirmedValue.current)}>Retry</button>
        </p>
      )}

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--secondary)]">
        <div className="h-full bg-[var(--primary)] transition-all duration-300" style={{ width: `${percentage}%` }} />
      </div>

      <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div>
    </div>
  );
}
