'use client';

import { useId } from 'react';
import { useCompletionDraft, useHabitCompletion } from './useHabitCompletionStore';
import { Button } from '@/components/ui';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { describeTimeAgainstTarget } from '@/lib/habits/time';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

interface TimeHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
  /** Carried row: saves for `dateKey` (the missed day) through the late path. */
  late?: boolean;
}

export function TimeHabit({ habit, completion: suppliedCompletion, dateKey, onUpdate, flat = false, late = false }: TimeHabitProps) {
  const { completion, isPending, saveError, save: saveCompletion, retry, updateNote } = useHabitCompletion(habit, suppliedCompletion, dateKey, onUpdate, late);
  const inputId = useId();
  const [time, setTime] = useCompletionDraft(completion?.completed_time?.slice(0, 5) ?? '', saveError);
  const saved = Boolean(completion?.completed && completion.completed_time);
  const comparison = describeTimeAgainstTarget(
    completion?.completed_time,
    habit.target_time
  );

  const save = () => { if (time) saveCompletion({ completed: true, completedTime: time }); };

  const detail = saved
    ? `Recorded at ${completion?.completed_time?.slice(0, 5)}${
        comparison ? ` · ${comparison}` : ''
      }`
    : `Target ${habit.target_time?.slice(0, 5) ?? 'not set'} · record when it happened`;

  return <div data-testid={`habit-time-${habit.id}`} className={flat ? `habit-row rounded-2xl border p-3 ${saved ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}` : `habit-row rounded-2xl border p-4 ${saved ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)] bg-[var(--card)]'}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="font-medium text-[var(--card-foreground)]">{habit.name}</p><p className="mt-1 text-sm text-[var(--muted-foreground)]">{detail}</p></div><div className="flex items-center gap-2"><label className="sr-only" htmlFor={inputId}>Completion time for {habit.name}</label><input id={inputId} type="time" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><Button size="sm" onClick={save} isLoading={isPending} disabled={!time}>Save time</Button></div></div><div className="mt-2">{saveError && <p role="alert" className="text-sm text-[var(--danger)]">Could not save. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={retry}>Retry</button></p>}<HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={updateNote} /></div></div>;
}
