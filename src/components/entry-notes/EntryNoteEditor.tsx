'use client';

import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui';
import { ENTRY_NOTE_MAX_LENGTH } from '@/lib/entry-notes';

/**
 * The note form for an entry card. It no longer owns its own disclosure summary — the card header's
 * NoteToggle controls `open`. It renders directly under the card title (small gap) inside the card,
 * and keeps the save/remove/counter behaviour and inline error handling.
 */
export function EntryNoteEditor({ label, initialNote, open, onSave, onSaved }: {
  label: string;
  initialNote?: string | null;
  open: boolean;
  onSave: (note: string) => Promise<string | null>;
  onSaved?: (note: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initialNote ?? '');
  const [saved, setSaved] = useState(initialNote ?? '');
  const [seen, setSeen] = useState(initialNote ?? '');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  // Follow a newer saved note; typed text stays.
  const incoming = initialNote ?? '';
  if (incoming !== seen) {
    setSeen(incoming);
    setSaved(incoming);
    if (draft === saved) setDraft(incoming);
  }

  const unsaved = draft !== saved || undefined;
  // A closed note keeps its typed text, so a new day still waits for it (see useDayRollover).
  if (!open) return unsaved ? <span hidden data-unsaved /> : null;

  return <form data-unsaved={unsaved} className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card)]/70 p-3" onSubmit={(event) => {
    event.preventDefault();
    setError('');
    startTransition(async () => {
      try {
        const note = await onSave(draft);
        setDraft(note ?? '');
        setSaved(note ?? '');
        onSaved?.(note ?? '');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save note.');
      }
    });
  }}>
    <label htmlFor={id} className="block text-sm font-medium">Note for {label}</label>
    <textarea id={id} value={draft} maxLength={ENTRY_NOTE_MAX_LENGTH} rows={3} onChange={(event) => setDraft(event.target.value)} className="min-h-20 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" />
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--muted-foreground)]">{draft.length}/{ENTRY_NOTE_MAX_LENGTH}</span><Button type="submit" size="sm" isLoading={pending} disabled={draft === saved}>{draft.trim() ? 'Save note' : saved ? 'Remove note' : 'Add note'}</Button></div>
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
  </form>;
}
