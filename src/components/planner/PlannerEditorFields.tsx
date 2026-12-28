'use client';
import type { PlannerSlotSearch, PlannerConflictHandler } from './ConflictPanel';
import { useId, useRef, useState } from 'react';
import { validateDurationMinutes } from '@/lib/planner/validation';
import type { PlannerOccurrence } from '@/types/planner';
export function unchangedSaved(occurrence: PlannerOccurrence | undefined, items: PlannerOccurrence[], draft: { date: string; time: string; duration: number }) {
  const saved = occurrence && items.find((item) => item.occurrenceKey === occurrence.occurrenceKey);
  if (!saved || saved.isAllDay || !saved.conflictsWith?.length) return undefined;
  return saved.dateKey === draft.date && (saved.startTime ?? '').slice(0, 5) === draft.time && saved.durationMinutes === draft.duration ? saved : undefined;
}

function durationProblem(value: number, maxMinutes: number) {
  try { validateDurationMinutes(value, maxMinutes); return null; } catch (e) { return e instanceof Error ? e.message : 'Enter a valid duration.'; }
}

/** An editor's minutes field; `check` shows the server rule's message (none when `skip`) and focuses the field, true when valid. */
export function useDurationField(duration: number, setDuration: (value: number) => void, maxMinutes: number) {
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const errorId = useId() + 'duration-error';
  const check = (skip = false) => { const problem = skip ? null : durationProblem(duration, maxMinutes); setError(problem); if (problem) ref.current?.focus(); return !problem; };
  const render = (label: string) => <Field label={label}><input ref={ref} type="number" min={5} max={maxMinutes} step={5} value={duration} onChange={(e) => { setDuration(Number(e.target.value)); if (error) setError(durationProblem(Number(e.target.value), maxMinutes)); }} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} className="planner-input" />{error && <p id={errorId} className="mt-1 text-xs text-[var(--danger)]">{error}</p>}</Field>;
  return { check, render };
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-semibold text-[var(--foreground)]">{label}<div className="mt-1 font-normal">{children}</div></label>; }

function clashNames(clashes: PlannerOccurrence[]) {
  const titles = [...new Set(clashes.map((item) => item.title))];
  if (titles.length <= 2) return titles.join(' and ');
  return `${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
}

/** Live warning for an editor draft that overlaps saved items; saving is still allowed. */
export function ConflictNotice({ clashes }: { clashes: PlannerOccurrence[] }) {
  if (!clashes.length) return null;
  return <p role="status" className="rounded-xl bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"><WarningIcon /> Clashes with {clashNames(clashes)}. You can still save.</p>;
}

function WarningIcon() { return <svg className="mr-1 inline h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 4.4 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" strokeWidth="2" strokeLinecap="round"/></svg>; }

export type ConflictTools = {
  search: PlannerSlotSearch;
  onResolve: PlannerConflictHandler;
};

export type TouchedBlock = { blockId: string; originalDate: string | null };

export async function settled<T>(call: () => Promise<T>) {
  try {
    return await call();
  } catch {
    return { data: null, error: 'Check your connection and try again.' };
  }
}

