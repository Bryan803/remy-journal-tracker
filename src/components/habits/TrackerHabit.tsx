'use client';

import { useEffect, useRef, useState } from 'react';
import type { Category, Habit, HabitCompletion } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { StatusMark } from '@/components/ui/StatusMark';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';
import { parseDecimalInput } from '@/lib/numbers';

interface TrackerHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
}

// Flat rows drop the bordered card; the bordered card is kept elsewhere (e.g. habit detail).
const shellClass = (flat: boolean) =>
  flat ? 'rounded-2xl border border-[var(--border)] p-3' : 'rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4';

export function TrackerHabit({ habit, completion, dateKey, onUpdate, flat = false }: TrackerHabitProps) {
  if (habit.tracker_mode === 'number') {
    return <NumberTrackerHabit habit={habit} completion={completion} dateKey={dateKey} onUpdate={onUpdate} flat={flat} />;
  }
  return <ChoiceTrackerHabit habit={habit} completion={completion} dateKey={dateKey} onUpdate={onUpdate} flat={flat} />;
}

function ChoiceTrackerHabit({ habit, completion, dateKey, onUpdate, flat = false }: TrackerHabitProps) {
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
    <div className={shellClass(flat)} aria-busy={isPending || undefined}>
      <div className="flex min-w-0 items-center gap-2">
        <StatusMark done={response !== null} size={22} className="shrink-0" />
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
            className="interaction-target min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold aria-pressed:border-[var(--done-border)] aria-pressed:bg-[var(--primary-soft)] aria-pressed:text-[var(--success)]"
          >
            {value ? habit.tracker_positive_label || 'Yes' : habit.tracker_negative_label || 'No'}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">Could not save the response. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={() => failed.current !== null && save(failed.current)}>Retry</button></p>}
      <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div>
    </div>
  );
}

function NumberTrackerHabit({ habit, completion, dateKey, onUpdate, flat = false }: TrackerHabitProps) {
  const initialValue = completion?.value;
  const [value, setValue] = useState(initialValue === null || initialValue === undefined ? '' : String(initialValue));
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const parsedValue = parseDecimalInput(value);
  const valid = parsedValue !== null;

  const save = async () => {
    if (!valid || isPending) return;
    setIsPending(true);
    setError('');
    const result = await recordCompletion({ habitId: habit.id, dateKey, completed: true, trackerValue: parsedValue });
    if (result.error || !result.data) setError(result.error?.message ?? 'Could not save the number.');
    else {
      const saved = result.data as HabitCompletion;
      setValue(String(saved.value));
      onUpdate?.(saved);
    }
    setIsPending(false);
  };

  return <div className={shellClass(flat)} aria-busy={isPending || undefined}>
    <div className="flex min-w-0 items-center gap-2"><StatusMark done={completion?.value !== null && completion?.value !== undefined} size={22} className="shrink-0" />{habit.categories && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: habit.categories.color }} />}<span className="truncate font-medium">{habit.name}</span>{completion?.value !== null && completion?.value !== undefined && <span className="ml-auto text-xs font-semibold text-[var(--muted-foreground)]">Logged</span>}</div>
    {habit.description && <p className="mt-1 text-sm text-[var(--muted-foreground)]">{habit.description}</p>}
    <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"><label htmlFor={`tracker-number-${habit.id}`} className="min-w-0 flex-1 text-sm font-medium">Value{habit.target_unit && <span className="font-normal text-[var(--muted-foreground)]"> ({habit.target_unit})</span>}<input id={`tracker-number-${habit.id}`} type="text" inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setError(''); }} onBlur={() => setTouched(true)} aria-invalid={Boolean(touched && value && !valid)} aria-describedby={touched && value && !valid ? `tracker-number-error-${habit.id}` : undefined} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 tabular-nums" placeholder="0 or -1.5" /></label><button type="submit" disabled={!valid || isPending} className="interaction-target min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] disabled:opacity-50">{isPending ? 'Saving…' : 'Save value'}</button></form>
    {touched && value && !valid && <p id={`tracker-number-error-${habit.id}`} role="alert" className="mt-2 text-sm text-[var(--danger)]">Enter a signed decimal number, such as 0, -1.5, or +2.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
    <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div>
  </div>;
}
