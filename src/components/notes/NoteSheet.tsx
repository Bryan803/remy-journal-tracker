'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { deleteNote, saveNote } from '@/actions/notes';
import { Button, ConfirmModal, Sheet } from '@/components/ui';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX } from '@/lib/notes/validation';
import { quickReminderTimes, reminderInstant } from '@/lib/notes/display';
import { addCalendarDays } from '@/lib/calendar-date';
import { localPartsFromTimestamp } from '@/lib/planner/time';
import type { Note, NoteType } from '@/types/database';
import { BellIcon, LockIcon, PinIcon } from './icons';

export interface SheetDraft {
  /** Present when editing an existing note or reminder. */
  id?: string;
  title: string;
  body: string;
  type: NoteType;
  reminder_at: string | null;
  is_pinned: boolean;
  is_private: boolean;
  /** Opened from an open note's "Remind me…" chip: heading reads "Remind me". */
  origin?: 'remind';
  /** The item's type before this edit (a note being turned into a reminder is still a note until saved). */
  originalType?: NoteType;
}

const TYPES: NoteType[] = ['regular', 'reminder'];

type WhenChoice = { kind: 'quick'; label: string } | { kind: 'pick' };

const chipBase =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
export function chipClass(on: boolean) {
  return `${chipBase} ${on
    // Selected keeps a --primary border (not fill colour alone) so the state reads without colour perception.
    ? 'border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--foreground)]'
    : 'border-[var(--border)] text-[var(--secondary-foreground)] hover:bg-[var(--secondary)]'}`;
}

const fieldClass =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

/**
 * The one add/edit form for notes and reminders, in the shared Sheet (bottom sheet on phones, right-hand
 * drawer from lg). The actions sit in the sheet footer so they stay reachable above the keyboard.
 */
export function NoteSheet({
  draft,
  timeZone,
  todayKey,
  onClose,
  onSaved,
  onDeleted,
  fallbackFocus,
}: {
  draft: SheetDraft;
  timeZone: string;
  todayKey: string;
  /** Where focus goes on close when the element that opened the sheet no longer exists. */
  fallbackFocus?: () => HTMLElement | null;
  onClose: () => void;
  onSaved: (note: Note, isNew: boolean) => void;
  onDeleted: (note: { id: string; type: NoteType }) => void;
}) {
  const isEdit = Boolean(draft.id);
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [type, setType] = useState<NoteType>(draft.type);
  const [isPinned, setIsPinned] = useState(draft.is_pinned);
  const [isPrivate, setIsPrivate] = useState(draft.is_private);
  const [now] = useState(() => Date.now());
  const quickTimes = quickReminderTimes(todayKey, timeZone, now);
  const initialParts = draft.reminder_at ? localPartsFromTimestamp(draft.reminder_at, timeZone) : null;
  const [when, setWhen] = useState<WhenChoice>(initialParts ? { kind: 'pick' } : { kind: 'quick', label: 'Tomorrow 09:00' });
  const [pickDate, setPickDate] = useState(initialParts?.dateKey ?? addCalendarDays(todayKey, 1));
  const [pickTime, setPickTime] = useState(initialParts?.time ?? '09:00');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const privateHintId = useId();

  const typeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const titleHintId = useId();

  const noun = type === 'reminder' ? 'reminder' : 'note';
  const heading = draft.origin === 'remind' ? 'Remind me' : `${isEdit ? 'Edit' : 'New'} ${noun}`;
  const originalType = draft.originalType ?? draft.type;

  // Sheet takes its close-time focus fallback as a ref; ours is a lookup, resolved only when read.
  const fallbackFn = useRef(fallbackFocus);
  useEffect(() => {
    fallbackFn.current = fallbackFocus;
  });
  const [fallbackTarget] = useState(() => ({
    get current() { return fallbackFn.current?.() ?? null; },
  }));

  // Radio-group keyboard pattern (as TaskFieldsEditor's priority): arrows move selection and focus.
  const onTypeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + TYPES.length) % TYPES.length;
    setType(TYPES[next]);
    typeRefs.current[next]?.focus();
  };

  const reminderAt = (): string | null => {
    if (type !== 'reminder') return null;
    if (when.kind === 'pick') return pickDate && pickTime ? reminderInstant(pickDate, pickTime, timeZone) : null;
    const quick = quickTimes.find((option) => option.label === when.label) ?? quickTimes[quickTimes.length - 1];
    return reminderInstant(quick.dateKey, quick.time, timeZone);
  };

  const canSave = title.trim().length > 0 && !saving && (type !== 'reminder' || (when.kind === 'quick' || Boolean(pickDate && pickTime)));

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    // An edit sends privacy only when changed here, so an old draft cannot undo a newer choice.
    const privacy = draft.id && isPrivate === draft.is_private ? {} : { is_private: isPrivate };
    const result = await saveNote({ title, body, type, reminder_at: reminderAt(), is_pinned: isPinned, ...privacy }, draft.id).catch(() => null);
    setSaving(false);
    if (!result || result.error || !result.data) {
      setError(result?.error?.message ? `Couldn't save: ${result.error.message}` : "Couldn't save. Please try again.");
      return;
    }
    onSaved(result.data, !isEdit);
  };

  const remove = async () => {
    if (!draft.id) return;
    setDeleting(true);
    const result = await deleteNote(draft.id).catch((error: Error) => ({ error }));
    setDeleting(false);
    setConfirmDelete(false);
    if (result.error) {
      setError("Couldn't delete. Please try again.");
      return;
    }
    onDeleted({ id: draft.id, type: originalType });
  };

  return (
    <>
      <Sheet
        title={heading}
        onClose={onClose}
        initialFocusRef={titleRef}
        fallbackFocus={fallbackTarget}
        // The delete confirm layered above owns Escape and outside clicks while it is open.
        dismissible={!confirmDelete}
        footer={
          <div className="grid gap-2">
            {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
            <div className="flex items-center gap-2">
              {isEdit && (
                <Button type="button" variant="secondary" className="text-[var(--danger)]" onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
              )}
              <Button type="submit" form={formId} className="flex-1" isLoading={saving} disabled={!canSave}>
                Save
              </Button>
            </div>
            {!title.trim() && (
              <p id={titleHintId} className="text-sm text-[var(--secondary-foreground)]">Add a title to save.</p>
            )}
          </div>
        }
      >
        <form
          id={formId}
          className="grid gap-4"
          onSubmit={(event) => { event.preventDefault(); void submit(); }}
        >
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--secondary)] p-1">
            {TYPES.map((value, index) => (
              <button
                key={value}
                ref={(node) => { typeRefs.current[index] = node; }}
                type="button"
                role="radio"
                aria-checked={type === value}
                tabIndex={type === value ? 0 : -1}
                onClick={() => setType(value)}
                onKeyDown={(event) => onTypeKeyDown(event, index)}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${type === value ? 'bg-[var(--card)] text-[var(--foreground)] shadow-[0_1px_3px_rgb(0_0_0_/_0.08)]' : 'text-[var(--secondary-foreground)] hover:text-[var(--foreground)]'}`}
              >
                {value === 'reminder' && <BellIcon />}
                {value === 'regular' ? 'Note' : 'Reminder'}
              </button>
            ))}
          </div>

          <label className="grid">
            <span className="sr-only">Title</span>
            <input
              ref={titleRef}
              value={title}
              required
              aria-describedby={title.trim() ? undefined : titleHintId}
              maxLength={NOTE_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={type === 'reminder' ? 'What should re;my remind you of?' : 'Title'}
              className={`${fieldClass} min-h-12 text-base font-semibold`}
            />
          </label>
          <label className="grid">
            <span className="sr-only">Details</span>
            <textarea
              value={body}
              maxLength={NOTE_BODY_MAX}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Details (optional)"
              rows={3}
              className={`${fieldClass} min-h-24 max-h-[40dvh] resize-none py-2.5 text-[0.95rem] leading-relaxed [field-sizing:content]`}
            />
          </label>

          {type === 'reminder' && (
            <div role="group" aria-label="When" className="grid gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]" aria-hidden="true">When</span>
              <div className="flex flex-wrap gap-2">
                {quickTimes.map((option) => (
                  <button key={option.label} type="button" aria-pressed={when.kind === 'quick' && when.label === option.label} onClick={() => setWhen({ kind: 'quick', label: option.label })} className={chipClass(when.kind === 'quick' && when.label === option.label)}>
                    {option.label}
                  </button>
                ))}
                <button type="button" aria-pressed={when.kind === 'pick'} onClick={() => setWhen({ kind: 'pick' })} className={chipClass(when.kind === 'pick')}>
                  Pick…
                </button>
              </div>
              {when.kind === 'pick' && (
                <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
                  <Field label="Date">
                    <input type="date" value={pickDate} onChange={(event) => setPickDate(event.target.value)} required className={`${fieldClass} min-h-11 tabular-nums`} />
                  </Field>
                  <Field label="Time">
                    <input type="time" value={pickTime} onChange={(event) => setPickTime(event.target.value)} required className={`${fieldClass} min-h-11 tabular-nums`} />
                  </Field>
                </div>
              )}
            </div>
          )}

          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={isPinned} onClick={() => setIsPinned((value) => !value)} className={chipClass(isPinned)}>
                <PinIcon />Pin
              </button>
              <button type="button" aria-pressed={isPrivate} aria-describedby={isPrivate ? privateHintId : undefined} onClick={() => setIsPrivate((value) => !value)} className={chipClass(isPrivate)}>
                <LockIcon />Keep private
              </button>
            </div>
            {isPrivate && (
              <p id={privateHintId} className="text-sm leading-6 text-[var(--muted-foreground)]">
                Private notes move to Private and stay out of Notes and Home reminders.
              </p>
            )}
          </div>
        </form>
      </Sheet>
      <ConfirmModal
        open={confirmDelete}
        title={`Delete this ${originalType === 'reminder' ? 'reminder' : 'note'}?`}
        pending={deleting}
        onConfirm={() => { void remove(); }}
        onClose={() => setConfirmDelete(false)}
      >
        “{draft.title}” will be removed for good.
      </ConfirmModal>
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs font-medium text-[var(--muted-foreground)]">
      {label}
      {children}
    </label>
  );
}
