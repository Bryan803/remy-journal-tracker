import Link from 'next/link';
import type { PlannerReminderCue } from '@/types/planner';

/**
 * ReminderCueStrip — the single "active reminder windows" strip shown on both the Planner and Home.
 * Titled card + horizontally-scrolling cue links. `openHref` adds a trailing "Open planner" link
 * (Home passes it; the Planner omits it since you're already there).
 */
export function ReminderCueStrip({ cues, openHref, headingId = 'reminder-cues-heading' }: { cues: PlannerReminderCue[]; openHref?: string; headingId?: string }) {
  if (cues.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <BellIcon />
        <h2 id={headingId} className="text-sm font-semibold">Active reminder windows</h2>
        <span className="text-xs text-[var(--muted-foreground)]">Shown until each item ends</span>
        {openHref && (
          <Link href={openHref} className="ml-auto inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary-text)]">
            Open planner <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {cues.map((cue) => (
          <Link key={cue.occurrenceKey} href={cue.href} className="inline-flex min-h-11 min-w-[12rem] items-center justify-between gap-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{cue.title}</span>
              <span className="block text-xs text-[var(--muted-foreground)]">{cue.startsAtLabel} · {cue.kind}</span>
            </span>
            <ChevronRightIcon />
          </Link>
        ))}
      </div>
    </section>
  );
}

function BellIcon() {
  return <svg className="h-4 w-4 text-[var(--accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function ChevronRightIcon() {
  return <svg className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m9 18 6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
