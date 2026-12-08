'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { updatePlannerWorkingHours } from '@/actions/preferences';
import { Button } from '@/components/ui';
import { DEFAULT_PLANNER_PREFERENCES, validateWorkingHours } from '@/lib/planner/working-hours';

interface PlannerWorkingHoursSettingProps {
  initialStart: string;
  initialEnd: string;
  /** The saved window could not be read; the defaults are placeholders, so editing stays off. */
  loadError?: boolean;
}

type Field = 'start' | 'end';

const { workStart: DEFAULT_START, workEnd: DEFAULT_END } = DEFAULT_PLANNER_PREFERENCES;
const inputClass = 'mt-1.5 min-h-11 w-full rounded-xl border bg-[var(--background)] px-3 text-sm tabular-nums text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60';

/** The start field is at fault only when it is unusable on its own; otherwise the end is. */
function invalidField(start: string): Field {
  return validateWorkingHours(start, start) === 'End must be after start.' ? 'end' : 'start';
}

export function PlannerWorkingHoursSetting({ initialStart, initialEnd, loadError = false }: PlannerWorkingHoursSettingProps) {
  const id = useId();
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState(initialStart);
  const [end, setEnd] = useState(initialEnd);
  const [saved, setSaved] = useState({ start: initialStart, end: initialEnd });
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: Field; message: string } | null>(null);
  const [serverError, setServerError] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const unchanged = start === saved.start && end === saved.end;
  const isDefault = start === DEFAULT_START && end === DEFAULT_END;

  const edit = (field: Field, value: string) => {
    // Keep HH:MM even if a browser reports seconds; the action rejects HH:MM:SS.
    const time = value.slice(0, 5);
    if (field === 'start') setStart(time);
    else setEnd(time);
    setFieldError(null);
    setServerError('');
    setJustSaved(false);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loadError) return;
    const invalid = validateWorkingHours(start, end);
    if (invalid) {
      const field = invalidField(start);
      setFieldError({ field, message: invalid });
      setJustSaved(false);
      (field === 'start' ? startRef : endRef).current?.focus();
      return;
    }
    setSaving(true);
    setServerError('');
    const result = await updatePlannerWorkingHours(start, end);
    if (result.error) {
      setServerError(result.error.message);
    } else {
      setSaved({ start, end });
      setJustSaved(true);
    }
    setSaving(false);
  };

  const describedBy = (field: Field) => (fieldError?.field === field ? `${helpId} ${errorId}` : helpId);

  return (
    <section aria-labelledby={`${id}-heading`} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <h2 id={`${id}-heading`} className="font-semibold text-[var(--card-foreground)]">Working hours</h2>
      <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--muted-foreground)]">
        “Move to next free slot” only searches this window. One window for every day.
      </p>
      {loadError ? (
        <p role="alert" className="mt-3 text-sm text-[var(--danger)]">
          Couldn’t load your working hours. Reload the page to edit them.
        </p>
      ) : null}
      <form onSubmit={save} noValidate className="mt-4">
        <div className="grid max-w-md grid-cols-2 gap-3">
          {(['start', 'end'] as const).map((field) => {
            const invalid = fieldError?.field === field;
            return (
              <div key={field}>
                <label htmlFor={`${id}-${field}`} className="block text-sm font-medium text-[var(--card-foreground)]">
                  {field === 'start' ? 'Start' : 'End'}
                </label>
                <input
                  ref={field === 'start' ? startRef : endRef}
                  id={`${id}-${field}`}
                  type="time"
                  step={300}
                  required
                  disabled={loadError}
                  value={field === 'start' ? start : end}
                  onChange={(event) => edit(field, event.target.value)}
                  aria-invalid={invalid ? true : undefined}
                  aria-describedby={describedBy(field)}
                  className={`${inputClass} ${invalid ? 'border-[var(--danger)]' : 'border-[var(--border)]'}`}
                />
              </div>
            );
          })}
        </div>
        {fieldError ? (
          <p id={errorId} className="mt-2 text-sm text-[var(--danger)]">{fieldError.message}</p>
        ) : null}
        <p id={helpId} className="mt-2 text-xs leading-5 text-[var(--muted-foreground)]">
          Default {DEFAULT_START}–{DEFAULT_END} · times in 5-minute steps
        </p>
        {serverError ? <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{serverError}</p> : null}
        <p role="status" className="sr-only">{justSaved ? 'Working hours saved.' : ''}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={loadError || saving || isDefault}
            onClick={() => {
              setStart(DEFAULT_START);
              setEnd(DEFAULT_END);
              setFieldError(null);
              setServerError('');
              setJustSaved(false);
            }}
          >
            Reset to {DEFAULT_START}–{DEFAULT_END}
          </Button>
          <Button type="submit" isLoading={saving} disabled={loadError || saving || unchanged}>
            {justSaved && unchanged ? 'Saved' : 'Save'}
          </Button>
        </div>
      </form>
    </section>
  );
}
