'use client';

import type { Habit, HabitCompletion, Category } from '@/types/database';
import { useHabitCompletion } from './useHabitCompletionStore';
import { StatusMark } from '@/components/ui/StatusMark';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

interface YesNoHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
  /** Carried row: saves for `dateKey` (the missed day) through the late path. */
  late?: boolean;
}

export function YesNoHabit({
  habit,
  completion: suppliedCompletion,
  dateKey,
  onUpdate,
  flat = false,
  late = false,
}: YesNoHabitProps) {
  const { completion, isPending, saveError, save, retry, updateNote } = useHabitCompletion(habit, suppliedCompletion, dateKey, onUpdate, late);
  const isCompleted = completion?.completed ?? false;
  const handleToggle = () => save((current) => ({ completed: !current?.completed }));

  return (
    <div
      data-testid={`habit-yesno-${habit.id}`}
      className={`min-w-0 transition-[background-color,border-color] ${
        flat
          ? `rounded-2xl border p-3 ${isCompleted ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}`
          : `rounded-2xl border p-4 ${
              isCompleted
                ? 'border-[var(--done-border)] bg-[var(--done-soft)]'
                : 'border-[var(--border)] bg-[var(--card)]'
            }`
      }`}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-label={isCompleted ? 'Mark as incomplete' : 'Mark as complete'}
        aria-pressed={isCompleted}
        aria-busy={isPending || undefined}
        className="interaction-target -m-1 flex min-h-11 w-full items-center gap-3 rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
          <StatusMark done={isCompleted} size={28} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {habit.categories && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}
            <span className={`truncate font-medium ${isCompleted ? 'line-through text-[var(--done-muted-foreground)]' : 'text-[var(--card-foreground)]'}`}>{habit.name}</span>
          </span>
          {habit.description && <span className="mt-0.5 block truncate text-sm text-[var(--muted-foreground)]">{habit.description}</span>}
        </span>
        {isPending && <span className="sr-only">Saving</span>}
      </button>
      {saveError && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">Could not save. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={retry}>Retry</button></p>}
      <div className="mt-2"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={updateNote} /></div>
    </div>
  );
}
