'use client';

import { useState, useTransition } from 'react';
import { recordCompletion } from '@/lib/habits/completions';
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
}

export function TimeHabit({ habit, completion, dateKey, onUpdate, flat = false }: TimeHabitProps) {
  const [time, setTime] = useState(completion?.completed_time?.slice(0, 5) ?? '');
  const [isPending, startTransition] = useTransition();
  const saved = Boolean(completion?.completed && completion.completed_time);
  const comparison = describeTimeAgainstTarget(
    completion?.completed_time,
    habit.target_time
  );

  const save = () => startTransition(async () => {
    if (!time) return;
    const result = await recordCompletion({ habitId: habit.id, dateKey, completed: true, completedTime: time });
    if (result.data) onUpdate?.(result.data as HabitCompletion);
  });

  const detail = saved
    ? `Recorded at ${completion?.completed_time?.slice(0, 5)}${
        comparison ? ` · ${comparison}` : ''
      }`
    : `Target ${habit.target_time?.slice(0, 5) ?? 'not set'} · record when it happened`;

  return <div data-testid={`habit-time-${habit.id}`} className={flat ? `rounded-2xl border p-3 ${saved ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}` : `rounded-2xl border p-4 ${saved ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)] bg-[var(--card)]'}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="font-medium text-[var(--card-foreground)]">{habit.name}</p><p className="mt-1 text-sm text-[var(--muted-foreground)]">{detail}</p></div><div className="flex items-center gap-2"><label className="sr-only" htmlFor={`habit-time-${habit.id}`}>Completion time for {habit.name}</label><input id={`habit-time-${habit.id}`} type="time" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><Button size="sm" onClick={save} isLoading={isPending} disabled={!time}>Save time</Button></div></div><div className="mt-2"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div></div>;
}
