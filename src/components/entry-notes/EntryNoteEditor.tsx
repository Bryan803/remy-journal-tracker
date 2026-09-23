'use client';

import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui';
import { ENTRY_NOTE_MAX_LENGTH } from '@/lib/entry-notes';

export function EntryNoteEditor({ label, initialNote, onSave }: { label: string; initialNote?: string | null; onSave: (note: string) => Promise<string | null> }) {
  const id = useId();
  const [draft, setDraft] = useState(initialNote ?? '');
  const [saved, setSaved] = useState(initialNote ?? '');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  return <details className="group rounded-xl border border-[var(--border)] bg-[var(--card)]/70">
    <summary className="interaction-target flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
      <span>{saved ? 'Edit entry note' : 'Add entry note'}</span><span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span>
    </summary>
    <form className="space-y-2 border-t border-[var(--border)] p-3" onSubmit={(event) => { event.preventDefault(); setError(''); startTransition(async () => { try { const note = await onSave(draft); setDraft(note ?? ''); setSaved(note ?? ''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save note.'); } }); }}>
      <label htmlFor={id} className="block text-sm font-medium">Note for {label}</label>
      <textarea id={id} value={draft} maxLength={ENTRY_NOTE_MAX_LENGTH} rows={3} onChange={(event) => setDraft(event.target.value)} className="min-h-20 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" />
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--muted-foreground)]">{draft.length}/{ENTRY_NOTE_MAX_LENGTH}</span><Button type="submit" size="sm" isLoading={pending} disabled={draft === saved}>{draft.trim() ? 'Save note' : saved ? 'Remove note' : 'Add note'}</Button></div>
      {error && <p role="alert" className="text-sm text-[#a33f3f] dark:text-[#f0aaaa]">{error}</p>}
    </form>
  </details>;
}
