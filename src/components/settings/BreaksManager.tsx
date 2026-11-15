'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { createBreak, deleteBreak, updateBreak } from '@/actions/breaks';
import { Button, ConfirmModal, Modal, ModalFooter } from '@/components/ui';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { MAX_BREAK_LABEL } from '@/lib/breaks';
import type { UserBreak } from '@/types/database';

const fieldClass = 'mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3';
const dateFormat: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

function rangeText(item: UserBreak) {
  const start = formatCalendarDateKey(item.start_date, dateFormat);
  return item.start_date === item.end_date ? start : `${start} to ${formatCalendarDateKey(item.end_date, dateFormat)}`;
}

/** Accessible name suffix for a break's actions: its label (or "break") and dates. */
const describe = (item: UserBreak) => `${item.label ?? 'break'}, ${rangeText(item)}`;

export function BreaksManager({ initialBreaks, todayKey, loadError = false, startOpen = false }: {
  initialBreaks: UserBreak[];
  todayKey: string;
  /** The list could not be read: show that, not "No breaks planned". */
  loadError?: boolean;
  /** Open the add form on first render (the Home "Take a break" link). */
  startOpen?: boolean;
}) {
  const [breaks, setBreaks] = useState(initialBreaks);
  const [draft, setDraft] = useState({ startDate: todayKey, endDate: todayKey, label: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const startDateRef = useRef<HTMLInputElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  /** The dialog opened from ?add=1 rather than a click, so Modal has no opener to return focus to. */
  const autoOpened = useRef(startOpen);
  const [message, setMessage] = useState('');
  const [toDelete, setToDelete] = useState<UserBreak | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [pending, startTransition] = useTransition();

  const sorted = [...breaks].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const current = sorted.filter((item) => item.end_date >= todayKey);
  const past = sorted.filter((item) => item.end_date < todayKey).reverse();

  // Open after mount, not in the first render: Modal portals on the client only, so opening during hydration mismatches the server HTML.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (startOpen) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    setOpen(false); setEditingId(null); setMessage('');
    if (autoOpened.current) {
      autoOpened.current = false;
      addButtonRef.current?.focus();
      router.replace('/settings/breaks', { scroll: false });
    }
  };
  const begin = (item?: UserBreak) => {
    autoOpened.current = false;
    setEditingId(item?.id ?? null);
    setDraft(item ? { startDate: item.start_date, endDate: item.end_date, label: item.label ?? '' } : { startDate: todayKey, endDate: todayKey, label: '' });
    setMessage('');
    setDeleteError('');
    setOpen(true);
  };
  const submit = () => startTransition(async () => {
    setDeleteError('');
    const result = editingId ? await updateBreak(editingId, draft) : await createBreak(draft);
    if (result.error || !result.data) { setMessage(result.error?.message ?? 'The break could not be saved.'); return; }
    const saved = result.data;
    setBreaks((items) => editingId ? items.map((item) => item.id === saved.id ? saved : item) : [...items, saved]);
    close();
  });
  const confirmDelete = () => {
    const target = toDelete;
    if (!target) return;
    startTransition(async () => {
      setDeleteError('');
      const result = await deleteBreak(target.id);
      if (result.error) setDeleteError("Couldn't delete this break. Please try again.");
      else {
        setDeleteError('');
        setBreaks((items) => items.filter((item) => item.id !== target.id));
      }
      setToDelete(null);
    });
  };

  const card = (item: UserBreak) => (
    <article key={item.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
      <p className="font-semibold text-[var(--card-foreground)]">{item.label ?? 'Break'}</p>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        {rangeText(item)}
        {item.start_date <= todayKey && todayKey <= item.end_date ? ' · On now' : ''}
      </p>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
        <Button variant="ghost" onClick={() => begin(item)} aria-label={`Edit ${describe(item)}`}>Edit</Button>
        <Button variant="danger" onClick={() => { setDeleteError(''); setToDelete(item); }} aria-label={`Delete ${describe(item)}`}>Delete</Button>
      </div>
    </article>
  );

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold">Breaks</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">Days away from your routine, like a trip or a sleepover. Habits are not due on break days and they never count against you.</p>
        </div>
        <Button ref={addButtonRef} onClick={() => begin()}>Add a break</Button>
      </div>
      <div className="mt-6 space-y-3">
        {deleteError && <p role="alert" className="text-sm text-[var(--danger)]">{deleteError}</p>}
        {loadError && breaks.length === 0 ? (
          <div role="alert" className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/50 p-7 text-center">
            <p className="font-semibold">Couldn&apos;t load your breaks</p>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">Refresh the page to try again.</p>
          </div>
        ) : current.length === 0 && past.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/50 p-7 text-center">
            <p className="font-semibold">No breaks planned</p>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">When you are away, add the dates here and rest easy.</p>
          </div>
        ) : current.map(card)}
        {past.length > 0 && (
          <details className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Past breaks ({past.length})</summary>
            <div className="mt-3 space-y-3">{past.map(card)}</div>
          </details>
        )}
      </div>
      <Modal isOpen={open} onClose={close} title={editingId ? 'Edit break' : 'Add a break'} initialFocusRef={startDateRef}>
        <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Start date<input ref={startDateRef} type="date" required value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} className={fieldClass} /></label>
              <label className="text-sm font-medium">End date<input type="date" required value={draft.endDate} min={draft.startDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} className={fieldClass} /></label>
            </div>
            <label className="block text-sm font-medium">Label <span className="font-normal text-[var(--muted-foreground)]">(optional)</span><input maxLength={MAX_BREAK_LABEL} placeholder="Trip with friends" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} className={fieldClass} /></label>
            {message && <p role="alert" className="text-sm text-[var(--danger)]">{message}</p>}
          </div>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={close} disabled={pending}>Cancel</Button>
            <Button type="submit" isLoading={pending} disabled={!draft.startDate || !draft.endDate}>Save break</Button>
          </ModalFooter>
        </form>
      </Modal>
      <ConfirmModal open={toDelete !== null} title="Delete this break?" pending={pending} onConfirm={confirmDelete} onClose={() => setToDelete(null)}>
        Those days will count as normal days again.
      </ConfirmModal>
    </div>
  );
}
