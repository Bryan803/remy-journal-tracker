'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { markBreakDay, unmarkBreakDay } from '@/actions/breaks';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import type { DayDetailData } from '@/lib/day-detail';

const shortDay = (dateKey: string) => formatCalendarDateKey(dateKey, { month: 'short', day: 'numeric' }, 'en-US');

/** "Trip · Nov 14 – Nov 17", or just the range when the break has no label. */
export function describeBreak(record: NonNullable<DayDetailData['breakRecord']>): string {
  const range = record.start === record.end ? shortDay(record.start) : `${shortDay(record.start)} – ${shortDay(record.end)}`;
  return record.label ? `${record.label} · ${range}` : range;
}

const actionClass = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:color-mix(in_srgb,var(--hero-foreground)_40%,transparent)] px-4 py-2 text-sm font-medium text-[var(--hero-foreground)] transition-colors hover:bg-[color:color-mix(in_srgb,var(--hero-foreground)_12%,transparent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-foreground)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--hero)] disabled:cursor-not-allowed disabled:opacity-60';

/** Mark or remove a single break day from the day hero. Reversible in one click, so no confirm dialog. */
export function DayBreakControls({ dateKey, todayKey, breakRecord, onBreak }: { dateKey: string; todayKey: string; breakRecord: DayDetailData['breakRecord']; onBreak: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{ dateKey: string; summary?: string; error?: string } | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  // After the server data swaps the hero state, keep keyboard focus on the new primary control.
  useEffect(() => {
    if (refocus.current && !isPending) {
      refocus.current = false;
      primaryRef.current?.focus();
    }
  }, [onBreak, isPending]);

  function run() {
    startTransition(async () => {
      refocus.current = true;
      setResult(null);
      let outcome: Awaited<ReturnType<typeof markBreakDay>>;
      try {
        outcome = await (onBreak ? unmarkBreakDay(dateKey) : markBreakDay(dateKey));
      } catch {
        outcome = { data: null, error: new Error('Could not update this day. Try again.') };
      }
      if (outcome.error || !outcome.data) {
        setResult({ dateKey, error: outcome.error?.message ?? 'Could not update this day. Try again.' });
        return;
      }
      setResult({ dateKey, summary: outcome.data.summary });
    });
  }

  const current = result?.dateKey === dateKey ? result : null;
  const label = onBreak ? 'Remove this day' : 'Mark as break day';
  return <div className="mt-4 border-t border-[color:color-mix(in_srgb,var(--hero-foreground)_20%,transparent)] pt-4">
    {onBreak && breakRecord && <p className="mb-3 text-sm font-medium text-[var(--hero-foreground)]">{describeBreak(breakRecord)}</p>}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button ref={primaryRef} type="button" onClick={run} disabled={isPending} aria-busy={isPending} className={actionClass}>{label}</button>
      {onBreak && <Link href="/settings/breaks" className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-medium text-[var(--hero-foreground)] underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-foreground)]">Edit break</Link>}
      {!onBreak && dateKey < todayKey && <p className="text-sm text-[var(--hero-muted)]">Past days stop counting as misses.</p>}
    </div>
    <p role="status" aria-live="polite" className={current?.summary ? 'mt-3 text-sm text-[var(--hero-muted)]' : 'sr-only'}>{current?.summary ?? ''}</p>
    {current?.error && <p role="alert" className="mt-3 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{current.error}</p>}
  </div>;
}
