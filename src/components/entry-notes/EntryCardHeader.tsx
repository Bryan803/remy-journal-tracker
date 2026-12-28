'use client';

import type { ReactNode } from 'react';

/**
 * NoteToggle — the tiny muted "✎ Note" subtext that sits 1–2 characters after a card title, in its
 * own element, top-aligned with the title's first line. Shows "✎ Note •" when a note exists.
 */
export function NoteToggle({ hasNote, open, onToggle, controlsId }: { hasNote: boolean; open: boolean; onToggle: () => void; controlsId?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controlsId}
      className="-my-3 min-h-11 min-w-11 shrink-0 text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] rounded"
    >
      ✎ Note{hasNote ? ' •' : ''}
    </button>
  );
}

/**
 * EntryCardHeader — the shared header for every entry card (yes/no, tracker, count, timed, one-day
 * tasks). Grid: [status] [title + note] [trailing]. The title and the note toggle are separate
 * elements in an `inline-flex items-start` cell so the "✎ Note" subtext stays top-aligned with the
 * title's first line even when the title wraps. The optional note editor renders under the title.
 */
export function EntryCardHeader({ status, title, note, trailing, noteEditor }: {
  status?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  trailing?: ReactNode;
  noteEditor?: ReactNode;
}) {
  return (
    <div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2">
        <div className="flex items-start pt-0.5">{status}</div>
        <div className="inline-flex min-w-0 items-start gap-1.5">
          <span className="min-w-0 font-medium text-[var(--foreground)] [text-wrap:balance]">{title}</span>
          {note}
        </div>
        <div className="flex items-start gap-1">{trailing}</div>
      </div>
      {noteEditor}
    </div>
  );
}
