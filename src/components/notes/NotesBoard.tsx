'use client';

import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition, type ReactNode } from 'react';
import { deleteNote, saveNote, setNoteStatus } from '@/actions/notes';
import type { Note, NoteType } from '@/types/database';

type NoteStatus = 'active' | 'completed' | 'dismissed';

export function NotesBoard({ initialNotes }: { initialNotes: Note[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState(initialNotes);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<NoteType>('regular');
  const [reminderAt, setReminderAt] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [message, setMessage] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const sections = useMemo(
    () => ({
      active: notes.filter((note) => !note.is_completed && !note.is_dismissed),
      completed: notes.filter((note) => note.is_completed),
      dismissed: notes.filter((note) => note.is_dismissed),
    }),
    [notes]
  );

  const create = () =>
    startTransition(async () => {
      setMessage('');
      const result = await saveNote({
        title,
        body,
        type,
        reminder_at: reminderAt ? new Date(reminderAt).toISOString() : null,
        is_private: isPrivate,
      });

      if (result.error || !result.data) {
        setMessage('The note could not be saved. Please try again.');
        return;
      }

      if (!result.data.is_private) {
        setNotes((current) => [result.data!, ...current]);
      }
      setMessage(
        result.data.is_private
          ? 'Private note saved. You can find it in Private.'
          : 'Note added.'
      );
      setTitle('');
      setBody('');
      setReminderAt('');
      setType('regular');
      setIsPrivate(false);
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
                  is_dismissed: status === 'dismissed',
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
      <h1 className="text-3xl font-semibold">Notes</h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">
        Keep ideas nearby, with reminders when timing matters.
      </p>

      <section className="mt-6 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_34px_rgb(48_61_52_/_0.06)]">
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Note title"
            className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]"
          />
          <select
            value={type}
            onChange={(event) => setType(event.target.value as NoteType)}
            className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)]"
          >
            <option value="regular">Regular note</option>
            <option value="reminder">Reminder</option>
          </select>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Write a note"
            className="min-h-24 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] sm:col-span-2"
          />
          {type === 'reminder' && (
            <input
              type="datetime-local"
              value={reminderAt}
              onChange={(event) => setReminderAt(event.target.value)}
              required
              className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[var(--foreground)]"
            />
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
            onClick={create}
            disabled={
              pending ||
              !title.trim() ||
              (type === 'reminder' && !reminderAt)
            }
            className="rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-95 disabled:opacity-50"
          >
            Add note
          </button>
          {message && (
            <p role="status" className="text-sm text-[var(--muted-foreground)]">
              {message}
            </p>
          )}
        </div>
      </section>

      <NoteSection
        title="Active"
        emptyMessage="No active notes."
        notes={sections.active}
        updatingId={updatingId}
        onStatus={changeStatus}
        onDelete={remove}
      />
      <NoteSection
        title="Completed"
        emptyMessage="Completed notes will rest here."
        notes={sections.completed}
        updatingId={updatingId}
        onStatus={changeStatus}
        onDelete={remove}
      />
      <NoteSection
        title="Dismissed"
        emptyMessage="Dismissed reminders will rest here."
        notes={sections.dismissed}
        updatingId={updatingId}
        onStatus={changeStatus}
        onDelete={remove}
      />
    </div>
  );
}

function NoteSection({
  title,
  emptyMessage,
  notes,
  updatingId,
  onStatus,
  onDelete,
}: {
  title: string;
  emptyMessage: string;
  notes: Note[];
  updatingId: string | null;
  onStatus: (id: string, status: NoteStatus) => void;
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
        <div className="grid gap-3 md:grid-cols-2">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              updating={updatingId === note.id}
              onStatus={onStatus}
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
  onDelete,
}: {
  note: Note;
  updating: boolean;
  onStatus: (id: string, status: NoteStatus) => void;
  onDelete: (id: string) => void;
}) {
  const status: NoteStatus = note.is_completed
    ? 'completed'
    : note.is_dismissed
      ? 'dismissed'
      : 'active';

  return (
    <article
      className={`rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] transition-all duration-200 ${
        updating ? 'scale-[0.985] opacity-60' : 'scale-100 opacity-100'
      }`}
    >
      <div className="flex justify-between gap-3">
        <div>
          <h3 className="font-semibold">{note.title}</h3>
          {note.type === 'reminder' && note.reminder_at && (
            <p className="mt-1 text-xs text-[#806d49] dark:text-[#d9c48b]">
              Reminder: {format(new Date(note.reminder_at), 'd MMMM yyyy, HH:mm')}
            </p>
          )}
        </div>
        <button
          onClick={() => onDelete(note.id)}
          aria-label={`Delete ${note.title}`}
          className="h-fit rounded-lg px-2 py-1 text-sm text-[#a34f4f] transition-all hover:bg-[#f6e4e1] active:scale-90 dark:text-[#e7a4a0] dark:hover:bg-[#4b2d2b]"
        >
          Delete
        </button>
      </div>
      {note.body && (
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--muted-foreground)]">
          {note.body}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {status === 'active' ? (
          <>
            <NoteAction onClick={() => onStatus(note.id, 'completed')}>
              Complete
            </NoteAction>
            {note.type === 'reminder' && (
              <NoteAction onClick={() => onStatus(note.id, 'dismissed')}>
                Dismiss
              </NoteAction>
            )}
          </>
        ) : (
          <NoteAction onClick={() => onStatus(note.id, 'active')}>
            Restore to active
          </NoteAction>
        )}
      </div>
    </article>
  );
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
      className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-sm font-medium text-[var(--secondary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#9ab1a3] hover:shadow-md active:translate-y-0 active:scale-95"
    >
      {children}
    </button>
  );
}
