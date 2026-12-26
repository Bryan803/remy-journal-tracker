'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { updateNoteContent } from '@/actions/notes';
import { ConfirmModal } from '@/components/ui';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX } from '@/lib/notes/validation';
import type { Note } from '@/types/database';
import { BackIcon, BellIcon, CheckIcon, LockIcon, PinIcon, TrashIcon } from './icons';
import { chipClass } from './NoteSheet';
import { useNoteAutosave, type AutosaveStatus, type NoteContent } from './useNoteAutosave';

/** After this long, "Saved just now" becomes "Saved at HH:MM". */
const SAVED_JUST_NOW_MS = 5000;

// Inset focus ring so the indicator stays inside the column gutter (overrides the global outline-offset).
const fieldFocus = 'rounded-lg px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]';

export interface NoteViewHandle {
  /** A save made elsewhere (the sheet) superseded this view's text; leaving must not resend it. */
  markSaved: () => void;
}

/**
 * An open note: a full-screen page on phones, the right-hand pane from lg. Title and body are edited in
 * place and autosave; Pin, Remind me… and Move to Private… are chips above the title. Every way out of
 * the note (back, remind, private, delete, blur, hiding the page) saves unsaved text first.
 */
export function NoteView({
  note,
  timeZone,
  focusBackOnMount = false,
  onBack,
  onChange,
  onSaved,
  onTogglePin,
  onRemind,
  onMakePrivate,
  onDelete,
  confirmed,
  isListed,
  onLeaveError,
  ref,
}: {
  note: Note;
  /** Server-confirmed title/body; differs from `note` when an earlier save failed (the note opens dirty). */
  confirmed?: NoteContent;
  /** False once the note has left the list, so leaving it sends nothing. */
  isListed?: () => boolean;
  /** The save made when leaving the note failed. */
  onLeaveError?: () => void;
  ref?: Ref<NoteViewHandle>;
  timeZone: string;
  /** Phone: move focus to the back control when the note opens as a new page. */
  focusBackOnMount?: boolean;
  onBack: () => void;
  onChange: (id: string, content: NoteContent) => void;
  onSaved: (note: Note) => void;
  onTogglePin: (note: Note) => void;
  onRemind: (note: Note, content: NoteContent) => void;
  onMakePrivate: (note: Note, content: NoteContent) => Promise<boolean>;
  onDelete: (note: Note) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body ?? '');
  const [confirm, setConfirm] = useState<'private' | 'delete' | null>(null);
  const [pending, setPending] = useState(false);
  const autosave = useNoteAutosave(note.id, { title: note.title, body: note.body ?? '' }, updateNoteContent, onSaved, { confirmed, isListed, onLeaveError });
  useImperativeHandle(ref, () => ({ markSaved: autosave.markSaved }), [autosave.markSaved]);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusBackOnMount) backRef.current?.focus();
    // Only when the note first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tab title follows the open note; the page title comes back when it closes.
  const originalDocTitle = useRef<string | null>(null);
  useEffect(() => {
    if (originalDocTitle.current === null) originalDocTitle.current = document.title;
    document.title = `${title.trim() || note.title} · Notes`;
  }, [title, note.title]);
  useEffect(() => () => {
    if (originalDocTitle.current !== null) document.title = originalDocTitle.current;
  }, []);

  const update = (next: NoteContent) => {
    setTitle(next.title);
    setBody(next.body);
    // The list keeps the last valid title with the new body, so an unsaved body outlives this view.
    onChange(note.id, next.title.trim() ? next : { title: note.title, body: next.body });
    autosave.change(next);
  };

  // Text to carry into a full save: the current title, or the last saved one while the field is empty.
  const currentContent = (): NoteContent => ({ title: title.trim() ? title : note.title, body });

  const back = async () => {
    const result = await autosave.flush();
    if (result !== 'error') onBack(); // On error the alert and Retry stay in view rather than losing text.
  };

  const remind = async () => {
    await autosave.flush();
    onRemind(note, currentContent());
  };

  const runConfirmed = async () => {
    setPending(true);
    await autosave.flush();
    const ok = confirm === 'private' ? await onMakePrivate(note, currentContent()) : await onDelete(note);
    setPending(false);
    if (ok) {
      autosave.markSaved(); // The text went with the action (or the note is gone): nothing left to send.
      setConfirm(null);
    }
  };

  return (
    <article aria-label={title.trim() || note.title} className="grid content-start gap-5">
      {/* Phone: back + save status on one row, chips below. Desktop: chips left, status right (one row). */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3">
        <button
          ref={backRef}
          type="button"
          onClick={() => { void back(); }}
          aria-label="Back to notes"
          className="col-start-1 row-start-1 -ml-2 inline-flex min-h-11 items-center gap-1 justify-self-start rounded-xl px-2 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] lg:hidden"
        >
          <BackIcon className="h-5 w-5" />Notes
        </button>
        <div className="col-span-2 row-start-2 flex flex-wrap gap-2 lg:col-span-1 lg:col-start-1 lg:row-start-1">
          <button type="button" aria-pressed={note.is_pinned} onClick={() => onTogglePin(note)} className={chipClass(note.is_pinned)}>
            <PinIcon />Pin
          </button>
          <button type="button" onClick={() => { void remind(); }} className={chipClass(false)}>
            <BellIcon />Remind me…
          </button>
          <button type="button" onClick={() => setConfirm('private')} className={chipClass(false)}>
            <LockIcon />Move to Private…
          </button>
        </div>
        <div className="col-start-2 row-start-1 flex items-center gap-1">
          <SaveStatus status={autosave.status} savedAt={autosave.savedAt} timeZone={timeZone} onRetry={() => { void autosave.flush(); }} />
          <button
            type="button"
            onClick={() => setConfirm('delete')}
            aria-label="Delete note"
            className="-mr-2 grid h-11 w-11 place-items-center rounded-xl text-[var(--secondary-foreground)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            <TrashIcon className="h-[1.1rem] w-[1.1rem]" />
          </button>
        </div>
      </div>

      <label className="-mt-1 grid border-b border-[var(--border)] pb-4">
        <span className="sr-only">Note title</span>
        <AutoTextarea
          value={title}
          maxLength={NOTE_TITLE_MAX}
          placeholder="Title"
          enterKeyHint="next"
          onChange={(event) => update({ title: event.target.value.replace(/\n/g, ' '), body })}
          onBlur={() => { void autosave.flush(); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              (event.currentTarget.closest('article')?.querySelector('[data-note-body]') as HTMLElement | null)?.focus();
            }
          }}
          className={`font-display w-full bg-transparent py-0.5 text-[1.75rem] font-[650] leading-tight text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] lg:text-[2rem] ${fieldFocus}`}
        />
      </label>
      <label className="grid">
        <span className="sr-only">Note body</span>
        <AutoTextarea
          data-note-body=""
          value={body}
          maxLength={NOTE_BODY_MAX}
          placeholder="Write freely. It saves as you go."
          onChange={(event) => update({ title, body: event.target.value })}
          onBlur={() => { void autosave.flush(); }}
          className={`min-h-[40dvh] w-full max-w-[65ch] bg-transparent py-1 text-base leading-[1.75] text-[var(--secondary-foreground)] placeholder:text-[var(--muted-foreground)] ${fieldFocus}`}
        />
      </label>

      <ConfirmModal
        open={confirm !== null}
        title={confirm === 'private' ? 'Move to Private?' : 'Delete this note?'}
        confirmLabel={confirm === 'private' ? 'Move to Private' : 'Delete'}
        pending={pending}
        onConfirm={() => { void runConfirmed(); }}
        onClose={() => setConfirm(null)}
      >
        {confirm === 'private'
          ? 'This note moves to Private and leaves this list. You can find it in Private, behind your PIN.'
          : `“${note.title}” will be removed for good.`}
      </ConfirmModal>
    </article>
  );
}

function SaveStatus({ status, savedAt, timeZone, onRetry }: { status: AutosaveStatus; savedAt: number | null; timeZone: string; onRetry: () => void }) {
  return (
    <>
      {/* Screen readers hear "Saved" once per burst of typing, never "Saving…". */}
      <span role="status" data-testid="note-save-announcer" className="sr-only">
        {status === 'saved' ? 'Saved' : status === 'needs-title' ? 'Add a title to save' : ''}
      </span>
      {status === 'error' ? (
        <span role="alert" className="inline-flex min-h-11 items-center gap-1.5 text-[0.8rem]">
          <span className="text-[var(--danger)]">Couldn&apos;t save —</span>
          <button type="button" onClick={onRetry} className="min-h-11 rounded-lg px-1.5 font-semibold text-[var(--primary-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
            Retry
          </button>
        </span>
      ) : (
        <span aria-hidden="true" className="inline-flex min-h-11 items-center gap-1.5 text-[0.8rem] text-[var(--secondary-foreground)]">
          {status === 'saving' && 'Saving…'}
          {status === 'saved' && savedAt !== null && <SavedLabel key={savedAt} savedAt={savedAt} timeZone={timeZone} />}
          {status === 'needs-title' && <span className="text-[color-mix(in_srgb,var(--warning)_80%,var(--foreground))]">Add a title to save</span>}
        </span>
      )}
    </>
  );
}

function SavedLabel({ savedAt, timeZone }: { savedAt: number; timeZone: string }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSettled(true), SAVED_JUST_NOW_MS);
    return () => clearTimeout(id);
  }, []);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(savedAt);
  return <><CheckIcon className="h-3.5 w-3.5" />{settled ? `Saved at ${time}` : 'Saved just now'}</>;
}
