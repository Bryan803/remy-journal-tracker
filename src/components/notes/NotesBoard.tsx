'use client';

import { Select } from '@/components/ui/Select';

import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { deleteNote, saveNote, setNoteStatus } from '@/actions/notes';
import type { Note, NoteType } from '@/types/database';

type NoteStatus = 'active' | 'completed';

export function NotesBoard({ initialNotes }: { initialNotes: Note[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState(initialNotes);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<NoteType>('regular');
  const [reminderAt, setReminderAt] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [quickTitle, setQuickTitle] = useState('');
  const [quickType, setQuickType] = useState<NoteType>('regular');
  const [quickReminderAt, setQuickReminderAt] = useState('');
  const noteBodyRef = useRef<HTMLTextAreaElement>(null);
  const manualBodyHeight = useRef(0);
  const autosizeBody = useCallback(() => {
    const element = noteBodyRef.current;
    if (!element) return;
    const maxHeight = window.innerHeight * 0.6;
    element.style.height = 'auto';
    const nextHeight = Math.min(maxHeight, Math.max(144, manualBodyHeight.current, element.scrollHeight));
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, []);
  useLayoutEffect(autosizeBody, [body, editingId, autosizeBody]);
  useEffect(() => {
    window.addEventListener('resize', autosizeBody);
    return () => window.removeEventListener('resize', autosizeBody);
  }, [autosizeBody]);

  const sections = useMemo(
    () => ({
      notes: notes.filter((note) => note.type === 'regular'),
      activeReminders: notes.filter(
        (note) => note.type === 'reminder' && !note.is_completed
      ),
      completedReminders: notes.filter(
        (note) => note.type === 'reminder' && note.is_completed
      ),
    }),
    [notes]
  );

  const resetForm = () => {
    setTitle('');
    setBody('');
    setReminderAt('');
    setType('regular');
    setIsPrivate(false);
    setEditingId(null);
  };

  const beginEdit = (note: Note) => {
    setEditingId(note.id);
    setTitle(note.title);
    setBody(note.body ?? '');
    setType(note.type);
    setReminderAt(note.reminder_at ? toLocalDateTimeInput(note.reminder_at) : '');
    setIsPrivate(Boolean(note.is_private));
    setMessage('');
    document.getElementById('note-editor')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const submit = () =>
    startTransition(async () => {
      setMessage('');
      const result = await saveNote({
        title,
        body,
        type,
        reminder_at: reminderAt ? new Date(reminderAt).toISOString() : null,
        is_private: isPrivate,
      }, editingId ?? undefined);

      if (result.error || !result.data) {
        setMessage('The note could not be saved. Please try again.');
        return;
      }

      setNotes((current) => result.data!.is_private
        ? current.filter((note) => note.id !== result.data!.id)
        : editingId
          ? current.map((note) => note.id === result.data!.id ? result.data! : note)
          : [result.data!, ...current]);
      setMessage(
        result.data.is_private
          ? 'Private note saved. You can find it in Private.'
          : editingId ? 'Note updated.' : 'Note added.'
      );
      resetForm();
      router.refresh();
    });

  const quickAdd = () => startTransition(async () => {
    setMessage('');
    const result = await saveNote({ title: quickTitle.trim(), body: '', type: quickType, reminder_at: quickType === 'reminder' ? new Date(quickReminderAt).toISOString() : null, is_private: false });
    if (result.error || !result.data) { setMessage('The note could not be saved. Please try again.'); return; }
    setNotes((current) => [result.data!, ...current]);
    setQuickTitle('');
    setMessage(quickType === 'reminder' ? 'Reminder added.' : 'Note added.');
    router.refresh();
  });

  const changeStatus = (id: string, status: NoteStatus) =>
    startTransition(async () => {
      setUpdatingId(id);
      const result = await setNoteStatus(id, status);
      if (!result.error) {
        setNotes((current) =>
          current.map((note) =>
            note.id === id
              ? {
                  ...note,
                  is_completed: status === 'completed',
                  is_dismissed: false,
                }
              : note
          )
        );
        router.refresh();
      } else {
        setMessage('The note status could not be updated.');
      }
      setUpdatingId(null);
    });

  const remove = (id: string) =>
    startTransition(async () => {
      setUpdatingId(id);
      const result = await deleteNote(id);
      if (!result.error) {
        setNotes((current) => current.filter((note) => note.id !== id));
        router.refresh();
      } else {
        setMessage('The note could not be deleted.');
      }
      setUpdatingId(null);
    });

  return (
    <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="mb-2 text-sm font-medium text-[var(--muted-foreground)]">A place to come back to</p><h1 className="text-4xl font-semibold tracking-tight [text-wrap:balance]">Notes</h1><p className="mt-3 max-w-prose text-sm leading-6 text-[var(--muted-foreground)]">Keep ideas nearby, with reminders when timing matters.</p></div>
        <p className="text-sm text-[var(--muted-foreground)] tabular-nums">{sections.notes.length} notes · {sections.activeReminders.length} active reminders</p>
      </header>

      <form aria-label="Quick add" onSubmit={(event) => { event.preventDefault(); if (quickTitle.trim() && !pending && (quickType !== 'reminder' || quickReminderAt)) quickAdd(); }} className="mt-6 rounded-3xl bg-[var(--secondary)] p-2 ring-1 ring-[var(--border)]">
        <div className="flex flex-wrap items-center gap-2 rounded-[1.25rem] bg-[var(--card)] p-3 sm:p-4">
          <div className="flex gap-1" aria-label="Quick add type">{(['regular', 'reminder'] as const).map((value) => <button key={value} type="button" aria-pressed={quickType === value} onClick={() => setQuickType(value)} className={`min-h-11 rounded-xl px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${quickType === value ? 'bg-[var(--primary-soft)] text-[var(--foreground)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)]'}`}>{value === 'regular' ? 'Note' : 'Reminder'}</button>)}</div>
          <label className="min-w-0 flex-1 basis-48"><span className="sr-only">Quick note title</span><input maxLength={200} required value={quickTitle} onChange={(event) => setQuickTitle(event.target.value)} placeholder="Capture an idea…" className="min-h-11 w-full rounded-xl bg-[var(--background)] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label>
          {quickType === 'reminder' && <label className="basis-full sm:basis-auto"><span className="sr-only">Quick reminder date and time</span><input required type="datetime-local" value={quickReminderAt} onChange={(event) => setQuickReminderAt(event.target.value)} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm" /></label>}
          <button disabled={pending || !quickTitle.trim() || (quickType === 'reminder' && !quickReminderAt)} className="min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50">{pending ? 'Adding…' : 'Add'}</button>
        </div>
      </form>
      {message && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{message}</p>}

      <details open={editingId ? true : undefined} id="note-editor" className="mt-4 scroll-mt-6 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_34px_rgb(48_61_52_/_0.06)]">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{editingId ? 'Edit note details' : 'Write a longer note or keep it private'}</summary>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{editingId ? 'Edit note' : 'New note'}</h2>
          {editingId && <button type="button" onClick={resetForm} className="min-h-11 rounded-xl px-3 text-sm font-medium text-[var(--muted-foreground)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Cancel edit</button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sr-only" htmlFor="note-title">Note title</label>
          <input
            id="note-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Note title"
            className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]"
          />
          <label className="sr-only" htmlFor="note-type">Note type</label>
          <Select
            id="note-type"
            value={type}
            onChange={(event) => setType(event.target.value as NoteType)}
            className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)]"
          >
            <option value="regular">Regular note</option>
            <option value="reminder">Reminder</option>
          </Select>
          <label className="sr-only" htmlFor="note-body">Note body</label>
          <textarea
            id="note-body"
            ref={noteBodyRef}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onPointerUp={(event) => { manualBodyHeight.current = event.currentTarget.getBoundingClientRect().height; autosizeBody(); }}
            placeholder="Write a note"
            rows={6}
            className="min-h-36 max-h-[60dvh] resize-y rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] sm:col-span-2"
          />
          {type === 'reminder' && (
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="note-reminder-at">Reminder date and time</label>
              <input id="note-reminder-at" type="datetime-local" value={reminderAt} onChange={(event) => setReminderAt(event.target.value)} required className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)]" />
            </div>
          )}
          <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-3 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(event) => setIsPrivate(event.target.checked)}
              className="mt-1 accent-[#6f96a3]"
            />
            <span>
              <span className="font-medium">Private note</span>
              <span className="mt-1 block text-[var(--muted-foreground)]">
                Private notes move directly to Private and stay out of Notes and
                Home reminders.
              </span>
            </span>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            onClick={submit}
            disabled={
              pending ||
              !title.trim() ||
              (type === 'reminder' && !reminderAt)
            }
            className="rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-95 disabled:opacity-50"
          >
            {editingId ? 'Save changes' : 'Add note'}
          </button>
        </div>
      </details>

      <NoteSection
        title="Notes"
        emptyMessage="No notes yet. Capture a title above, then add details whenever you need them."
        notes={sections.notes}
        updatingId={updatingId}
        onStatus={changeStatus}
        onEdit={beginEdit}
        onDelete={remove}
      />
      <NoteSection
        title="Active reminders"
        emptyMessage="Nothing waiting on a date. Choose Reminder above to set your next nudge."
        notes={sections.activeReminders}
        updatingId={updatingId}
        onStatus={changeStatus}
        onEdit={beginEdit}
        onDelete={remove}
      />
      <details className="mt-8 rounded-2xl bg-[var(--secondary)] p-4">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Completed reminders · {sections.completedReminders.length}</summary>
        <NoteSection
        title="Completed"
        emptyMessage="Completed reminders will rest here. Finish an active reminder to make room for the next one."
        notes={sections.completedReminders}
        updatingId={updatingId}
        onStatus={changeStatus}
        onEdit={beginEdit}
        onDelete={remove}
      />
      </details>
    </div>
  );
}

function NoteSection({
  title,
  emptyMessage,
  notes,
  updatingId,
  onStatus,
  onEdit,
  onDelete,
}: {
  title: string;
  emptyMessage: string;
  notes: Note[];
  updatingId: string | null;
  onStatus: (id: string, status: NoteStatus) => void;
  onEdit: (note: Note) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-xl font-semibold">{title}</h2>
        <span className="rounded-full bg-[var(--secondary)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted-foreground)]">
          {notes.length}
        </span>
      </div>
      {notes.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--border)] p-5 text-sm text-[var(--muted-foreground)]">
          {emptyMessage}
        </p>
      ) : (
        <div className="columns-1 gap-4 md:columns-2">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              updating={updatingId === note.id}
              onStatus={onStatus}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function NoteCard({
  note,
  updating,
  onStatus,
  onEdit,
  onDelete,
}: {
  note: Note;
  updating: boolean;
  onStatus: (id: string, status: NoteStatus) => void;
  onEdit: (note: Note) => void;
  onDelete: (id: string) => void;
}) {
  const status: NoteStatus = note.is_completed ? 'completed' : 'active';
  const [expanded, setExpanded] = useState(false);
  const isLong = Boolean(note.body && (note.body.length > 240 || note.body.split('\n').length > 4));
  const bodyId = `note-body-${note.id}`;
  const [now] = useState(() => Date.now());
  const overdue = note.type === 'reminder' && !note.is_completed && Boolean(note.reminder_at && new Date(note.reminder_at).getTime() < now);

  return (
    <article
      aria-label={`${note.title}${overdue ? ' — overdue' : ''}`}
      className={`mb-4 break-inside-avoid rounded-2xl border-t-4 ${overdue ? 'border-[var(--danger)] bg-[var(--danger-soft)]' : note.type === 'reminder' ? 'border-[var(--warning)] bg-[var(--card)]' : 'border-[var(--primary)] bg-[var(--card)]'} p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] transition-opacity duration-200 motion-reduce:transition-none ${
        updating ? 'scale-[0.985] opacity-60' : 'scale-100 opacity-100'
      }`}
    >
      <div className="flex justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold [text-wrap:balance]">{note.title}</h3>
          {note.type === 'reminder' && note.reminder_at && (
            <p className={`mt-2 inline-block rounded-lg px-2 py-1 text-xs tabular-nums ${overdue ? 'bg-[var(--card)] text-[var(--danger)]' : 'bg-[var(--warning-soft)] text-[var(--warning)]'}`}>
              {overdue ? 'Overdue · ' : 'Due · '}{format(new Date(note.reminder_at), 'd MMM yyyy, HH:mm')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <button onClick={() => onEdit(note)} aria-label={`Edit ${note.title}`} className="min-h-11 rounded-lg px-2 text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Edit</button>
          <button onClick={() => onDelete(note.id)} aria-label={`Delete ${note.title}`} className="min-h-11 rounded-lg px-2 text-sm text-[#a34f4f] transition-all hover:bg-[#f6e4e1] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] dark:text-[#e7a4a0] dark:hover:bg-[#4b2d2b]">Delete</button>
        </div>
      </div>
      {note.body && (
        <p id={bodyId} className={`mt-3 break-words whitespace-pre-wrap text-sm leading-6 text-[var(--muted-foreground)] ${isLong && !expanded ? 'line-clamp-4' : ''}`}>
          {note.body}
        </p>
      )}
      {isLong && <button type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded((value) => !value)} className="mt-2 min-h-11 rounded-lg pr-3 text-sm font-semibold text-[#477760] hover:text-[#294f43] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] dark:text-[#9bc7b4]">{expanded ? 'Show less' : 'Show more'}</button>}
      {note.type === 'reminder' && (
        <div className="mt-4 flex flex-wrap gap-2">
          {status === 'active' ? (
            <NoteAction onClick={() => onStatus(note.id, 'completed')}>
              Complete
            </NoteAction>
          ) : (
            <NoteAction onClick={() => onStatus(note.id, 'active')}>
              Restore to active
            </NoteAction>
          )}
        </div>
      )}
    </article>
  );
}

function toLocalDateTimeInput(timestamp: string): string {
  const date = new Date(timestamp);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function NoteAction({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-sm font-medium text-[var(--secondary-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      {children}
    </button>
  );
}
