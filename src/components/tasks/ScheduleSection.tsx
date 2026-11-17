'use client';

import Link from 'next/link';
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { rescheduleTask, scheduleTask, unscheduleTask } from '@/actions/tasks';
import { Button, ConfirmModal } from '@/components/ui';
import { DateChips } from '@/components/ui/DateChips';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { TRACKER_LABEL_MAX } from '@/lib/text-limits';
import type { ListTask, ListTaskStatus } from '@/lib/tasks/list';
import type { DayTask, DayTaskType } from '@/types/database';

const TYPES: { value: DayTaskType; label: string; hint: string }[] = [
  { value: 'yes_no', label: 'Yes / No', hint: 'Tick it off once, here or on the day.' },
  { value: 'track', label: 'Tracked', hint: 'Count progress toward a target on the day.' },
  { value: 'time', label: 'Timed', hint: 'Record a clock time on the day, such as when you woke up.' },
];

const fieldClass = 'mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
const shortDate = (dateKey: string) => formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' });
const isDateKey = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
/** Done, or progress logged on the day (a tracked count above 0 or a recorded time): removing it loses that. */
const hasProgress = (dayTask: DayTask, done: boolean) => done || (dayTask.current_value ?? 0) > 0 || Boolean(dayTask.completed_time);

/** Runs a server action; a thrown error (offline, expired session) reads as a failure with no detail. */
async function attempt<T>(run: () => Promise<{ data: T | null; error: unknown }>): Promise<{ data: T | null; message: string | null }> {
  try {
    const result = await run();
    if (!result.error && result.data) return { data: result.data, message: null };
    return { data: null, message: (result.error as { message?: string } | null)?.message ?? '' };
  } catch {
    return { data: null, message: '' };
  }
}
const failure = (what: string, message: string) => (message ? `${what}: ${message}` : `${what}. Try again.`);

export interface ScheduleSectionProps {
  task: ListTask;
  status: ListTaskStatus;
  /** Today in the profile time zone. */
  todayKey: string;
  /** The task's linked day task after a change: the new or moved one, or null once removed from its day. */
  onChange: (dayTask: DayTask | null) => void;
}

/**
 * ScheduleSection — puts a list task on a day, moves it, or takes it off again.
 *
 * Not on a day: a date and a type (Yes / No, Tracked with a target, Timed). On a day: the date, with
 * "Change day" and "Remove from day". The due date is a separate field and is not touched here.
 */
export function ScheduleSection({ task, status, todayKey, onChange }: ScheduleSectionProps) {
  const { dayTask } = task;
  const [mode, setMode] = useState<'idle' | 'schedule' | 'move'>('idle');
  const [date, setDate] = useState(todayKey);
  const [type, setType] = useState<DayTaskType>('yes_no');
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState('');
  const [invalid, setInvalid] = useState<{ field: 'date' | 'target'; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'schedule' | 'move' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const typeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const headingId = useId();
  const id = useId();

  const reset = () => { setMode('idle'); setInvalid(null); setError(null); };

  // Radio-group keyboard pattern (as the priority control): arrows move selection and focus.
  const onTypeKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + TYPES.length) % TYPES.length;
    setType(TYPES[next].value);
    setInvalid(null);
    typeRefs.current[next]?.focus();
  };

  const schedule = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!isDateKey(date)) { setInvalid({ field: 'date', message: 'Choose a date.' }); return; }
    const targetValue = Number(target);
    if (type === 'track' && !(target.trim() && Number.isFinite(targetValue) && targetValue > 0)) { setInvalid({ field: 'target', message: 'Enter a target above 0.' }); return; }
    setInvalid(null);
    setBusy('schedule');
    const result = await attempt(() => scheduleTask(task.id, { taskDate: date, type, ...(type === 'track' ? { targetValue, targetUnit: unit.trim() || 'times' } : {}) }));
    setBusy(null);
    if (!result.data) { setError(failure('Couldn’t schedule it', result.message ?? '')); return; }
    setMode('idle');
    onChange(result.data);
  };

  const move = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!dayTask) return;
    if (!isDateKey(date)) { setInvalid({ field: 'date', message: 'Choose a date.' }); return; }
    setInvalid(null);
    if (date === dayTask.task_date) { setMode('idle'); return; }
    setBusy('move');
    const result = await attempt(() => rescheduleTask(task.id, date));
    setBusy(null);
    if (!result.data) { setError(failure('Couldn’t move it', result.message ?? '')); return; }
    setMode('idle');
    // Only the date moves; the progress already loaded for this day task stays as it is.
    onChange({ ...dayTask, task_date: date });
  };

  const remove = async () => {
    setError(null);
    setBusy('remove');
    const result = await attempt(() => unscheduleTask(task.id));
    setBusy(null);
    setConfirmRemove(false);
    if (!result.data) { setError(failure('Couldn’t remove it from the day', result.message ?? '')); return; }
    setMode('idle');
    onChange(null);
  };

  const dateField = (
    <div>
      <label className="block text-sm font-medium" htmlFor={`${id}-date`}>Date
        <input
          id={`${id}-date`}
          type="date"
          value={date}
          aria-invalid={invalid?.field === 'date' ? true : undefined}
          aria-describedby={invalid?.field === 'date' ? `${id}-invalid` : undefined}
          onChange={(event) => { setDate(event.target.value); setInvalid(null); }}
          className={fieldClass}
        />
      </label>
      <div className="mt-2"><DateChips todayKey={todayKey} value={date} onSelect={(value) => { setDate(value); setInvalid(null); }} /></div>
    </div>
  );
  const messages = (
    <>
      {invalid && <p id={`${id}-invalid`} role="alert" className="text-sm text-[var(--danger)]">{invalid.message}</p>}
      {error && <p role="alert" className="break-words text-sm text-[var(--danger)]">{error}</p>}
    </>
  );

  return (
    <section aria-labelledby={headingId} className="grid gap-3">
      <h3 id={headingId} className="text-sm font-medium">Schedule</h3>

      {dayTask ? (
        <>
          <div className="grid gap-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-6">
              <CalendarIcon />
              <span className="font-medium">{status.carriedOver ? `Carried over from ${shortDate(dayTask.task_date)}` : dayTask.task_date === todayKey ? 'Today' : shortDate(dayTask.task_date)}</span>
            </p>
            {status.kind === 'scheduled_typed' && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-6 text-[var(--muted-foreground)]">
                <span>{dayTask.type === 'track' ? 'Tracked' : 'Timed'}</span>
                {status.progressLabel && <span className="font-medium tabular-nums text-[var(--foreground)]">{status.progressLabel}</span>}
                <Link href={`/day/${dayTask.task_date}`} className="inline-flex min-h-11 items-center rounded-lg font-medium text-[var(--primary-text)] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Open it on its day</Link>
              </p>
            )}
            {status.done && <p className="text-sm leading-6 text-[var(--muted-foreground)]">Removing it from the day keeps this task done.</p>}
          </div>

          {mode === 'move' ? (
            <form onSubmit={move} noValidate className="grid gap-3">
              {dateField}
              {messages}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={reset} disabled={busy !== null}>Cancel</Button>
                <Button type="submit" size="sm" isLoading={busy === 'move'}>Move</Button>
              </div>
            </form>
          ) : (
            <>
              {messages}
              <div className="flex flex-wrap gap-2">
                {!status.done && <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={() => { setDate(dayTask.task_date); setInvalid(null); setError(null); setMode('move'); }}>Change day</Button>}
                <Button type="button" variant="secondary" size="sm" isLoading={busy === 'remove'} onClick={() => { if (hasProgress(dayTask, status.done)) setConfirmRemove(true); else void remove(); }}>Remove from day</Button>
              </div>
            </>
          )}
          <ConfirmModal open={confirmRemove} title="Remove from day?" confirmLabel="Remove" pending={busy === 'remove'} onConfirm={() => { void remove(); }} onClose={() => setConfirmRemove(false)}>
            <p>Its progress on {shortDate(dayTask.task_date)} will be lost. The task stays in your list.</p>
          </ConfirmModal>
        </>
      ) : status.done ? (
        <p className="text-sm leading-6 text-[var(--muted-foreground)]">This task is done. Un-tick it to add it to a day.</p>
      ) : mode === 'schedule' ? (
        <form onSubmit={schedule} noValidate className="grid gap-3">
          {dateField}
          <div role="radiogroup" aria-label="Type" aria-describedby={`${id}-type-hint`}>
            <span className="block text-sm font-medium" aria-hidden="true">Type</span>
            <div className="mt-1.5 flex w-full gap-1 rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1">
              {TYPES.map((option, index) => {
                const selected = type === option.value;
                return (
                  <button
                    key={option.value}
                    ref={(node) => { typeRefs.current[index] = node; }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => { setType(option.value); setInvalid(null); }}
                    onKeyDown={(event) => onTypeKeyDown(event, index)}
                    className={`min-h-11 min-w-0 flex-1 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${selected ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p id={`${id}-type-hint`} className="mt-1.5 text-sm leading-6 text-[var(--muted-foreground)]">{TYPES.find((option) => option.value === type)?.hint}</p>
          </div>
          {type === 'track' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium" htmlFor={`${id}-target`}>Target
                <input
                  id={`${id}-target`}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={target}
                  placeholder="10"
                  aria-invalid={invalid?.field === 'target' ? true : undefined}
                  aria-describedby={invalid?.field === 'target' ? `${id}-invalid` : undefined}
                  onChange={(event) => { setTarget(event.target.value); setInvalid(null); }}
                  className={`${fieldClass} tabular-nums placeholder:text-[var(--muted-foreground)]`}
                />
              </label>
              <label className="text-sm font-medium" htmlFor={`${id}-unit`}>Unit
                <input id={`${id}-unit`} value={unit} placeholder="times" maxLength={TRACKER_LABEL_MAX} onChange={(event) => setUnit(event.target.value)} className={`${fieldClass} placeholder:text-[var(--muted-foreground)]`} />
              </label>
            </div>
          )}
          {messages}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={reset} disabled={busy !== null}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={busy === 'schedule'}>Schedule</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-sm leading-6 text-[var(--muted-foreground)]">Not on a day yet.</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => { setDate(todayKey); setMode('schedule'); }}>Add to a day</Button>
        </div>
      )}
    </section>
  );
}

function CalendarIcon() {
  return <svg className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2.5v3M10.5 2.5v3" /></svg>;
}
