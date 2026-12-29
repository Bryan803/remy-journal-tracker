'use client';

import type { Habit, HabitCompletion, Category } from '@/types/database';
import { useHabitCompletion } from './useHabitCompletionStore';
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
  /** Carried row: saves for `dateKey` (the missed day) through the late path. */
  late?: boolean;
  /** Shown while this day has no number of its own (see carriedCountValue). */
  carriedValue?: number;
}

export function CountHabit({ habit, completion: suppliedCompletion, dateKey, onUpdate, flat = false, late = false, carriedValue = 0 }: CountHabitProps) {
  const { completion, isPending, saveError, save, retry, updateNote } = useHabitCompletion(habit, suppliedCompletion, dateKey, onUpdate, late);
  const currentValue = completion?.value ?? carriedValue;
  const targetValue = habit.target_value ?? 1;
  const step = habit.increment_step ?? 1;
  const isCompleted = currentValue >= targetValue;
  const percentage = Math.min((currentValue / targetValue) * 100, 100);
  // A value already over the target stays until it is lowered.
  const max = habit.allow_over_target ? undefined : Math.max(targetValue, currentValue);
  const updateValue = (newValue: number) => {
    const value = Math.min(max ?? Infinity, Math.max(0, Math.round(newValue * 100) / 100));
    save({ completed: value >= targetValue, value });
  };

  return (
    <div
      data-testid={`habit-count-${habit.id}`}
      className={`habit-row ${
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
            max={max}
            label={`${currentValue} / ${targetValue}${habit.target_unit ? ` ${habit.target_unit}` : ''}`}
            ariaLabel={`${habit.name} count`}
            clearOnEnter
            onCommit={updateValue}
          />
        }
      />

      {saveError && (
        <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
          Could not save.{' '}
          <button type="button" className="font-semibold underline" onClick={retry}>Retry</button>
        </p>
      )}

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--secondary)]">
        <div className="habit-progress__fill h-full bg-[var(--primary)]" style={{ width: `${percentage}%` }} />
      </div>

      <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={updateNote} /></div>
    </div>
  );
}
