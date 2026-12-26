import type { JournalEntry, JournalAttachment } from '@/types/database';
import {
  upsertJournalEntry,
  deleteJournalEntry,
  addAttachment,
  removeAttachment,
} from '@/actions/journal';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import type { PendingJournalImage } from './AttachmentGrid';

const AUTOSAVE_DELAY_MS = 5000;
const FORGET_DELAY_MS = 10_000;

interface JournalDraftState {
  content: string;
  isPrivate: boolean;
  entry: JournalEntry | null;
  attachments: JournalAttachment[];
  pendingUploads: PendingJournalImage[];
  isUploading: boolean;
  /** What the server confirmed. `savedPrivate` is null when a failed save may still have changed it. */
  savedContent: string;
  savedPrivate: boolean | null;
  isSaving: boolean;
  lastSaved: Date | null;
}

type Notify = (message: string) => void;

const isBlank = (state: JournalDraftState) =>
  !state.content.trim() && state.attachments.length === 0 && state.pendingUploads.length === 0;

export function hasUnsavedChanges(state: JournalDraftState): boolean {
  if (!state.entry && isBlank(state)) return false;
  return state.content !== state.savedContent || state.isPrivate !== state.savedPrivate;
}

const needsSave = (state: JournalDraftState) => hasUnsavedChanges(state) || state.pendingUploads.length > 0;

/**
 * One day's writing and its save queue. It lives outside the editor component, so leaving the page neither drops text
 * nor starts a second queue for the same entry. Only one request runs at a time; edits made meanwhile are sent next.
 */
function createJournalDraft(
  userId: string,
  date: string,
  initialEntry: JournalEntry | null,
  initialAttachments: JournalAttachment[],
) {
  const key = draftKey(userId, date);
  const content = initialEntry?.content_markdown ?? '';
  const isPrivate = initialEntry?.is_private ?? false;
  let state: JournalDraftState = {
    content,
    isPrivate,
    entry: initialEntry,
    attachments: initialAttachments,
    pendingUploads: [],
    isUploading: false,
    savedContent: content,
    savedPrivate: isPrivate,
    isSaving: false,
    lastSaved: null,
  };
  const listeners = new Set<() => void>();
  let isOpen = false;
  let notify: Notify = () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<boolean> | null = null;
  let removeBlank = false;

  const get = () => state;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const update = (patch: Partial<JournalDraftState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const fail = (message: string) => {
    notify(isOpen
      ? message
      : `Your journal entry for ${formatCalendarDateKey(date, { day: 'numeric', month: 'long' })} could not be saved. Open that day again to retry.`);
    return false;
  };

  const removeEntry = async (entry: JournalEntry) => {
    const sent = state.content;
    const { error } = await deleteJournalEntry(entry.id);
    if (error) return fail('Failed to remove empty entry');
    // The next save inserts a new row, which is public unless told otherwise.
    update({ entry: null, savedContent: sent, savedPrivate: false, lastSaved: new Date() });
    return true;
  };

  const saveText = async () => {
    const sent = { content: state.content, isPrivate: state.isPrivate };
    // Always sent when private: if the row is gone, this save inserts one, and a new row is public unless told otherwise.
    const sendsPrivacy = sent.isPrivate || sent.isPrivate !== state.savedPrivate;
    const result = await (sendsPrivacy
      ? upsertJournalEntry(userId, date, sent.content || null, sent.isPrivate)
      : upsertJournalEntry(userId, date, sent.content || null)
    ).catch(() => null);
    if (!result?.data || result.error) {
      if (sendsPrivacy) update({ savedPrivate: null });
      return fail('Failed to save entry');
    }
    const savedPrivate = result.data.is_private ?? sent.isPrivate;
    update({
      entry: result.data,
      savedContent: sent.content,
      savedPrivate,
      // Another device may have changed it; a tick made during this save still wins.
      isPrivate: state.isPrivate === sent.isPrivate ? savedPrivate : state.isPrivate,
      lastSaved: new Date(),
    });
    return true;
  };

  const attachPendingUploads = async (entryId: string) => {
    let failed = false;
    for (const image of state.pendingUploads) {
      const attachment = await addAttachment(entryId, 'image', image.path, undefined, image)
        .then((result) => result.data, () => null);
      if (!attachment) {
        failed = true;
      } else if (state.pendingUploads.includes(image)) {
        update({
          attachments: [...state.attachments, attachment],
          pendingUploads: state.pendingUploads.filter((pending) => pending !== image),
        });
      } else {
        // Deleted while it was being attached.
        await removeAttachment(attachment.id);
      }
    }
    return failed ? fail('Entry saved, but an attachment could not be saved') : true;
  };

  const run = async (): Promise<boolean> => {
    try {
      for (;;) {
        const { entry } = state;
        const removable = entry && isBlank(state) && !state.isUploading;
        if (!needsSave(state) && !(removable && removeBlank)) return true;
        if (!state.isSaving) update({ isSaving: true });
        if (removable) {
          if (!(await removeEntry(entry))) return false;
        } else {
          if ((!entry || hasUnsavedChanges(state)) && !(await saveText())) return false;
          if (state.entry && !(await attachPendingUploads(state.entry.id))) return false;
        }
        // Newer typing has its own timer.
        if (timer) return true;
      }
    } catch {
      return fail('Failed to save entry');
    } finally {
      if (state.isSaving) update({ isSaving: false });
    }
  };

  const isIdle = () => !isOpen && !running && !state.isUploading && !needsSave(state);
  // Kept for a moment after the save: a page read just before it landed still carries the older text.
  const forgetWhenIdle = () => {
    if (!isIdle()) return;
    setTimeout(() => {
      if (isIdle() && drafts.get(key) === draft) drafts.delete(key);
    }, FORGET_DELAY_MS);
  };

  /** Save now. Resolves true once everything up to this call is saved. `removeBlank` also deletes an untouched blank entry. */
  const flush = (options: { removeBlank?: boolean } = {}): Promise<boolean> => {
    clearTimer();
    if (options.removeBlank) removeBlank = true;
    running ??= run().finally(() => {
      running = null;
      removeBlank = false;
      forgetWhenIdle();
    });
    return running;
  };

  const schedule = () => {
    clearTimer();
    if (needsSave(state)) timer = setTimeout(() => { void flush(); }, AUTOSAVE_DELAY_MS);
    else forgetWhenIdle();
  };

  const change = (
    patch: Partial<Pick<JournalDraftState, 'content' | 'isPrivate' | 'attachments' | 'pendingUploads' | 'isUploading'>>,
  ) => {
    update(patch);
    schedule();
  };

  /** Ties the draft to an open editor. The returned function saves and lets go. */
  const open = (onError: Notify) => {
    isOpen = true;
    notify = onError;
    drafts.set(key, draft);
    schedule();
    return () => {
      isOpen = false;
      void flush();
    };
  };

  const draft = { get, subscribe, change, flush, open };
  return draft;
}

type JournalDraft = ReturnType<typeof createJournalDraft>;

// Memory only, never browser storage: this is private text. Filled by an open editor, so it stays empty on the server.
const drafts = new Map<string, JournalDraft>();
const draftKey = (userId: string, date: string) => `${userId}/${date}`;

/** The draft still held for this day (unsaved, saving, or saved a moment ago), else a new one from the server's copy. */
export function getJournalDraft(
  userId: string,
  date: string,
  initialEntry: JournalEntry | null,
  initialAttachments: JournalAttachment[],
): JournalDraft {
  return drafts.get(draftKey(userId, date)) ?? createJournalDraft(userId, date, initialEntry, initialAttachments);
}
