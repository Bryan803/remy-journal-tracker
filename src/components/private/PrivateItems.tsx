'use client';

import { format, parseISO } from 'date-fns';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import {
  deletePrivateItem,
  makePrivateItemPublic,
  setPrivateReminderCompleted,
  type PrivateItemKind,
} from '@/actions/private-items';
import { getMarkdownPreview } from '@/lib/utils/markdown';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { NoteType } from '@/types/database';

export interface PrivateHabitItem {
  id: string;
  name: string;
}

export interface PrivateJournalItem {
  id: string;
  entry_date: string;
  content_markdown: string | null;
}

export interface PrivateNoteItem {
  id: string;
  title: string;
  body: string;
  type: NoteType;
  reminder_at: string | null;
  is_completed: boolean;
}

interface DeleteTarget {
  kind: PrivateItemKind;
  id: string;
  label: string;
}

export function PrivateItems({
  initialHabits,
  initialEntries,
  initialNotes,
}: {
  initialHabits: PrivateHabitItem[];
  initialEntries: PrivateJournalItem[];
  initialNotes: PrivateNoteItem[];
}) {
  const router = useRouter();
  const [habits, setHabits] = useState(initialHabits);
  const [entries, setEntries] = useState(initialEntries);
  const [notes, setNotes] = useState(initialNotes);
  const [message, setMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [pending, startTransition] = useTransition();

  const removeFromView = (kind: PrivateItemKind, id: string) => {
    if (kind === 'habit') {
      setHabits((current) => current.filter((item) => item.id !== id));
    } else if (kind === 'journal') {
      setEntries((current) => current.filter((item) => item.id !== id));
    } else {
      setNotes((current) => current.filter((item) => item.id !== id));
    }
  };

  const makePublic = (kind: PrivateItemKind, id: string) =>
    startTransition(async () => {
      setMessage('');
      const result = await makePrivateItemPublic(kind, id);
      if (result.error) {
        setMessage('That item could not be made public.');
        return;
      }
      removeFromView(kind, id);
      setMessage('Item moved back to its regular page.');
      router.refresh();
    });

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    startTransition(async () => {
      const result = await deletePrivateItem(target.kind, target.id);
      if (result.error) {
        setMessage('That private item could not be deleted.');
        return;
      }
      removeFromView(target.kind, target.id);
      setDeleteTarget(null);
      setMessage('Private item deleted.');
      router.refresh();
    });
  };

  const changeReminderStatus = (id: string, completed: boolean) =>
    startTransition(async () => {
      const result = await setPrivateReminderCompleted(id, completed);
      if (result.error) {
        setMessage('That reminder could not be updated.');
        return;
      }
      setNotes((current) =>
        current.map((note) =>
          note.id === id ? { ...note, is_completed: completed } : note
        )
      );
      router.refresh();
    });

  return (
    <>
      {message && (
        <p
          role="status"
          className="mt-5 rounded-xl bg-[var(--secondary)] px-4 py-3 text-sm text-[var(--secondary-foreground)]"
        >
          {message}
        </p>
      )}

      <PrivateSection title="Habits" empty="No private habits yet.">
        {habits.map((habit) => (
          <PrivateCard key={habit.id} title={habit.name}>
            <ActionLink href={`/habits/${habit.id}`}>Open</ActionLink>
            <ActionLink href={`/habits/${habit.id}/edit`}>Edit</ActionLink>
            <CardButton onClick={() => makePublic('habit', habit.id)}>
              Make public
            </CardButton>
            <DeleteButton
              onClick={() =>
                setDeleteTarget({
                  kind: 'habit',
                  id: habit.id,
                  label: habit.name,
                })
              }
            />
          </PrivateCard>
        ))}
      </PrivateSection>

      <PrivateSection title="Journal" empty="No private journal entries yet.">
        {entries.map((entry) => (
          <PrivateCard
            key={entry.id}
            title={format(parseISO(entry.entry_date), 'EEEE, d MMMM yyyy')}
            description={getMarkdownPreview(entry.content_markdown, 140)}
          >
            <ActionLink href={`/journal/${entry.entry_date}`}>Open</ActionLink>
            <ActionLink href={`/journal/${entry.entry_date}/edit`}>
              Edit
            </ActionLink>
            <CardButton onClick={() => makePublic('journal', entry.id)}>
              Make public
            </CardButton>
            <DeleteButton
              onClick={() =>
                setDeleteTarget({
                  kind: 'journal',
                  id: entry.id,
                  label: format(parseISO(entry.entry_date), 'd MMMM yyyy'),
                })
              }
            />
          </PrivateCard>
        ))}
      </PrivateSection>

      <PrivateSection title="Notes and reminders" empty="No private notes yet.">
        {notes.map((note) => (
          <PrivateCard
            key={note.id}
            title={note.title}
            description={note.body || undefined}
            eyebrow={
              note.type === 'reminder' && note.reminder_at
                ? `Reminder · ${format(new Date(note.reminder_at), 'd MMMM yyyy, HH:mm')}`
                : 'Note'
            }
          >
            {note.type === 'reminder' && (
              <CardButton
                onClick={() =>
                  changeReminderStatus(note.id, !note.is_completed)
                }
              >
                {note.is_completed ? 'Restore to active' : 'Complete'}
              </CardButton>
            )}
            <CardButton onClick={() => makePublic('note', note.id)}>
              Make public
            </CardButton>
            <DeleteButton
              onClick={() =>
                setDeleteTarget({
                  kind: 'note',
                  id: note.id,
                  label: note.title,
                })
              }
            />
          </PrivateCard>
        ))}
      </PrivateSection>

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !pending && setDeleteTarget(null)}
        title="Delete private item?"
        size="sm"
      >
        <p className="text-sm text-[var(--muted-foreground)]">
          Delete <strong>{deleteTarget?.label}</strong>? This cannot be undone.
        </p>
        <ModalFooter>
          <Button
            variant="secondary"
            onClick={() => setDeleteTarget(null)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button variant="danger" onClick={confirmDelete} isLoading={pending}>
            Delete
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}

function PrivateSection({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode;
}) {
  const items = Array.isArray(children) ? children : [children];
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {items.length > 0 ? (
          children
        ) : (
          <p className="text-sm text-[var(--muted-foreground)]">{empty}</p>
        )}
      </div>
    </section>
  );
}

function PrivateCard({
  title,
  description,
  eyebrow,
  children,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      {eyebrow && (
        <p className="mb-1 text-xs font-medium text-[#806d49] dark:text-[#d9c48b]">
          {eyebrow}
        </p>
      )}
      <h3 className="font-semibold">{title}</h3>
      {description && (
        <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--muted-foreground)]">
          {description}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">{children}</div>
    </article>
  );
}

function ActionLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl bg-[var(--primary)] px-3 py-1.5 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0"
    >
      {children}
    </Link>
  );
}

function CardButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-sm font-medium text-[var(--secondary-foreground)] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0"
    >
      {children}
    </button>
  );
}

function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border border-[#e8c7c2] px-3 py-1.5 text-sm font-medium text-[#a34f4f] transition-all hover:bg-[#f6e4e1] active:scale-95 dark:border-[#68413e] dark:text-[#e7a4a0] dark:hover:bg-[#4b2d2b]"
    >
      Delete
    </button>
  );
}
