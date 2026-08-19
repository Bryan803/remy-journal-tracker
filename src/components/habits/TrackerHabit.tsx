'use client';

import { useEffect, useRef, useState } from 'react';
import type { Category, Habit, HabitCompletion } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';

interface TrackerHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion: HabitCompletion) => void;
}

export function TrackerHabit({ habit, completion, dateKey, onUpdate }: TrackerHabitProps) {
  const [response, setResponse] = useState<boolean | null>(completion?.tracker_response ?? null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState(false);
  const confirmed = useRef<boolean | null>(completion?.tracker_response ?? null);
  const desired = useRef<boolean | null>(completion?.tracker_response ?? null);
  const failed = useRef<boolean | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (saving.current) return;
    const next = completion?.tracker_response ?? null;
    confirmed.current = next;
    desired.current = next;
    setResponse(next);
  }, [completion]);

  const flush = async () => {
    if (saving.current) return;
    saving.current = true;
    setIsPending(true);
    while (desired.current !== null && desired.current !== confirmed.current) {
      const responseToSave = desired.current;
      const result = await recordCompletion({ habitId: habit.id, dateKey, completed: true, trackerResponse: responseToSave });
      if (result.error || !result.data) {
        failed.current = responseToSave;
        desired.current = confirmed.current;
        setResponse(confirmed.current);
        setError(true);
        break;
      }
      const saved = result.data as HabitCompletion;
      confirmed.current = saved.tracker_response ?? responseToSave;
      failed.current = null;
      onUpdate?.(saved);
    }
    saving.current = false;
    setIsPending(false);
  };

  const save = (next: boolean) => {
    desired.current = next;
    setResponse(next);
    setError(false);
    void flush();
  };

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4" aria-busy={isPending || undefined}>
      <div className="flex min-w-0 items-center gap-2">
        {habit.categories && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}
        <span className="truncate font-medium">{habit.name}</span>
        {response !== null && <span className="ml-auto text-xs font-semibold text-[var(--muted-foreground)]">Logged</span>}
      </div>
      {habit.description && <p className="mt-1 text-sm text-[var(--muted-foreground)]">{habit.description}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {([true, false] as const).map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={response === value}
            onClick={() => save(value)}
            className="interaction-target min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold aria-pressed:border-[#5f8f70] aria-pressed:bg-[#e3f1e6] dark:aria-pressed:bg-[#294433]"
          >
            {value ? habit.tracker_positive_label || 'Yes' : habit.tracker_negative_label || 'No'}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[#a33f3f]">Could not save the response. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={() => failed.current !== null && save(failed.current)}>Retry</button></p>}
    </div>
  );
}
