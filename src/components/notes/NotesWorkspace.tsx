'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { deleteNote, saveNote, setNotePinned, setNoteStatus } from '@/actions/notes';
import { Button, useToast } from '@/components/ui';
import { filterNotes, sortNotes, sortReminders, type NotesFilter } from '@/lib/notes/display';
import type { Note, NoteType } from '@/types/database';
import { ComingUpBand } from './ComingUpBand';
import { PlusIcon } from './icons';
import { NoteSheet, type SheetDraft } from './NoteSheet';
import { NotesList } from './NotesList';
import { NoteView, type NoteViewHandle } from './NoteView';
import { withLeftText, type NoteContent } from './useNoteAutosave';

const NOTE_PARAM = 'note';

function noteIdFromLocation(): string | null {
  return new URLSearchParams(window.location.search).get(NOTE_PARAM);
}

const DESKTOP_QUERY = '(min-width: 1024px)';

function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia?.(DESKTOP_QUERY);
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}
const desktopSnapshot = () => Boolean(window.matchMedia?.(DESKTOP_QUERY).matches);
const serverDesktopSnapshot = () => false;

/** Focus an element by id after React has painted the change that (re)creates it. */
function focusSoon(...ids: Array<string | null | undefined>) {
  requestAnimationFrame(() => {
    for (const id of ids) {
      const element = id ? document.getElementById(id) : null;
      if (element) { element.focus(); return; }
    }
  });
}

const rowId = (id: string) => `note-row-${id}`;
const SEARCH_ID = 'notes-search';

const contentOf = (note: Note): NoteContent => ({ title: note.title, body: note.body ?? '' });

function newDraft(type: NoteType): SheetDraft {
  return { title: '', body: '', type, reminder_at: null, is_pinned: false, is_private: false };
}

/**
 * Notes page ("Desk"): a Coming up band of reminders, a searchable notes list, and the open note
 * (right pane on desktop, a full-screen page on phones; `?note=<id>` so browser Back closes it).
 * All adding and reminder editing goes through one sheet/drawer (NoteSheet).
 */
export function NotesWorkspace({
  initialNotes,
  timeZone,
  todayKey,
  breakDays,
  initialNoteId = null,
}: {
  initialNotes: Note[];
  timeZone: string;
  todayKey: string;
  breakDays?: readonly string[];
  initialNoteId?: string | null;
}) {
  const { addToast } = useToast();
  const [notes, setNotes] = useState(() => withLeftText(initialNotes));
  const [selectedId, setSelectedId] = useState<string | null>(initialNoteId);
  // True while the open note is the desktop default (not chosen by the user, not from `?note=`).
  const [autoDefault, setAutoDefault] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NotesFilter>('all');
  const [sheet, setSheet] = useState<SheetDraft | null>(null);
  const [sheetKey, setSheetKey] = useState(0);
  const [viewRevision, setViewRevision] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Note id whose back control takes focus when it opens as a page (phone).
  const [focusBackId, setFocusBackId] = useState<string | null>(null);
  // True when this page pushed the `?note=` history entry, so closing can go Back instead of stacking entries.
  const pushedEntry = useRef(false);
  // Set when closeNote itself calls history.back(): that popstate is ours and must not move focus again.
  const ownPop = useRef(false);
  const isDesktop = useSyncExternalStore(subscribeDesktop, desktopSnapshot, serverDesktopSnapshot);
  // Title/body the server has confirmed per note. The list itself shows typed (maybe unsaved) text, so an
  // open note's autosave baseline comes from here: a failed save keeps the note dirty when it reopens.
  const [confirmed, setConfirmed] = useState(() => new Map(initialNotes.map((item) => [item.id, contentOf(item)])));
  const confirm = (saved: Note) => setConfirmed((current) => new Map(current).set(saved.id, contentOf(saved)));
  const viewRef = useRef<NoteViewHandle>(null);

  const regular = useMemo(() => sortNotes(notes.filter((note) => note.type === 'regular')), [notes]);
  const activeReminders = useMemo(() => sortReminders(notes.filter((note) => note.type === 'reminder' && !note.is_completed)), [notes]);
  const doneReminders = useMemo(() => notes.filter((note) => note.type === 'reminder' && note.is_completed), [notes]);
  const visible = useMemo(() => filterNotes(regular, query, filter, timeZone, todayKey), [regular, query, filter, timeZone, todayKey]);
  // Only public, regular notes open here; anything else in the URL is ignored. On desktop with nothing
  // chosen, the first visible note is shown (no history entry: it is a default, not a navigation).
  const explicit = regular.find((note) => note.id === selectedId) ?? null;
  const selected = explicit ?? (isDesktop && visible.length > 0 ? visible[0] : null);
  // Once shown, the default becomes the explicit selection (state only, no URL/history), so re-sorting,
  // unpinning or editing it out of a search never swaps the note being edited.
  if (selected && !explicit) { setSelectedId(selected.id); setAutoDefault(true); }
  // Dropping below lg: a default nobody chose must not keep a phone on a note page (Back would leave Notes).
  if (!isDesktop && autoDefault) { setAutoDefault(false); setSelectedId(null); }
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selected?.id ?? null;
  });
  // Ids that can be open here. A layout effect, so it is current before a closing note's autosave cleanup runs.
  const listedIds = useRef<Set<string>>(new Set());
  useLayoutEffect(() => {
    listedIds.current = new Set(regular.map((note) => note.id));
  }, [regular]);
  const isListed = useCallback((id: string) => listedIds.current.has(id), []);

  useEffect(() => {
    const onPop = () => {
      pushedEntry.current = false;
      if (ownPop.current) {
        ownPop.current = false;
        return;
      }
      const closing = selectedRef.current;
      const next = noteIdFromLocation();
      setSelectedId(next);
      setAutoDefault(false);
      if (!next) focusSoon(closing ? rowId(closing) : null, SEARCH_ID);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // The phone FAB sits where toasts appear; lift the toast stack while it is shown.
  const fabShown = selected === null || isDesktop;
  useEffect(() => {
    const root = document.documentElement;
    if (fabShown) root.style.setProperty('--toast-lift', '4.25rem');
    return () => { root.style.removeProperty('--toast-lift'); };
  }, [fabShown]);

  const openNote = (id: string) => {
    if (id === selected?.id && selectedId) return;
    const url = `${window.location.pathname}?${NOTE_PARAM}=${encodeURIComponent(id)}`;
    if (selected) {
      window.history.replaceState(null, '', url);
    } else {
      window.history.pushState(null, '', url);
      pushedEntry.current = true;
      if (!isDesktop) {
        window.scrollTo?.({ top: 0 });
        setFocusBackId(id);
      }
    }
    setSelectedId(id);
    setAutoDefault(false);
  };

  /** Close the open note. Focus goes to `focusRow` (default: the closed note's row), else the search field. */
  const closeNote = useCallback((focusRow?: string | null) => {
    const closingId = selectedRef.current;
    setSelectedId(null);
    setFocusBackId(null);
    if (pushedEntry.current) {
      pushedEntry.current = false;
      ownPop.current = true;
      window.history.back();
    } else if (window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    const target = focusRow === undefined ? closingId : focusRow;
    focusSoon(target ? rowId(target) : null, SEARCH_ID);
  }, []);

  /** The row after `id` in the visible list (or before it, at the end). */
  const neighbourRow = (id: string) => {
    const index = visible.findIndex((note) => note.id === id);
    if (index < 0) return null;
    return visible[index + 1]?.id ?? visible[index - 1]?.id ?? null;
  };

  const patch = (id: string, values: Partial<Note>) =>
    setNotes((current) => current.map((note) => (note.id === id ? { ...note, ...values } : note)));
  const removeLocal = (id: string) => setNotes((current) => current.filter((note) => note.id !== id));

  const openSheet = (draft: SheetDraft) => {
    setSheet(draft);
    setSheetKey((value) => value + 1);
  };

  const togglePin = async (note: Note) => {
    const pinned = !note.is_pinned;
    patch(note.id, { is_pinned: pinned });
    const result = await setNotePinned(note.id, pinned).catch((error: Error) => ({ error }));
    if (result.error) {
      patch(note.id, { is_pinned: !pinned });
      addToast("Couldn't update the pin. Please try again.", 'error');
    }
  };

  const toggleDone = async (note: Note, done: boolean) => {
    setBusyId(note.id);
    const result = await setNoteStatus(note.id, done ? 'completed' : 'active').catch((error: Error) => ({ error }));
    setBusyId(null);
    if (result.error) {
      addToast("Couldn't update that reminder. Please try again.", 'error');
      return;
    }
    if (done) {
      const index = activeReminders.findIndex((item) => item.id === note.id);
      const next = activeReminders[index + 1] ?? activeReminders[index - 1];
      focusSoon(next ? `reminder-done-${next.id}` : null, 'notes-coming-up-heading');
    }
    patch(note.id, { is_completed: done, is_dismissed: false });
    addToast(done ? `Done: ${note.title}` : `Back on your list: ${note.title}`, 'success');
  };

  const makePrivate = async (note: Note, content: NoteContent) => {
    const result = await saveNote({ title: content.title, body: content.body, type: note.type, reminder_at: note.reminder_at, is_private: true }, note.id).catch(() => null);
    if (!result || result.error || !result.data) {
      addToast("Couldn't move this note to Private. Please try again.", 'error');
      return false;
    }
    closeNote(neighbourRow(note.id));
    removeLocal(note.id);
    addToast('Moved to Private. You can find it there.', 'success');
    return true;
  };

  const removeNote = async (note: Note) => {
    const result = await deleteNote(note.id).catch((error: Error) => ({ error }));
    if (result.error) {
      addToast("Couldn't delete this note. Please try again.", 'error');
      return false;
    }
    closeNote(neighbourRow(note.id));
    removeLocal(note.id);
    addToast('Note deleted.', 'success');
    return true;
  };

  const handleSheetSaved = (saved: Note, isNew: boolean) => {
    setSheet(null);
    confirm(saved);
    if (saved.id === selected?.id) viewRef.current?.markSaved();
    const leavesList = saved.is_private || saved.type === 'reminder';
    if (saved.id === selected?.id && leavesList) closeNote(neighbourRow(saved.id));
    if (saved.is_private) {
      removeLocal(saved.id);
      addToast('Saved to Private. You can find it there.', 'success');
      return;
    }
    setNotes((current) => (current.some((note) => note.id === saved.id)
      ? current.map((note) => (note.id === saved.id ? saved : note))
      : [saved, ...current]));
    if (saved.id === selected?.id) setViewRevision((value) => value + 1);
    const noun = saved.type === 'reminder' ? 'Reminder' : 'Note';
    addToast(isNew ? `${noun} added.` : `${noun} saved.`, 'success');
  };

  const handleSheetDeleted = ({ id, type }: { id: string; type: NoteType }) => {
    setSheet(null);
    if (id === selected?.id) viewRef.current?.markSaved();
    if (id === selected?.id) closeNote(neighbourRow(id));
    removeLocal(id);
    addToast(type === 'reminder' ? 'Reminder deleted.' : 'Note deleted.', 'success');
  };

  const noteOpen = selected !== null;

  return (
    <div className="mx-auto max-w-6xl pb-4">
      <div className={noteOpen ? 'hidden lg:block' : undefined}>
        <header className="flex items-center justify-between gap-4 pt-1 sm:pt-2">
          <h1 id="notes-heading" tabIndex={-1} className="text-[2.125rem] leading-none focus:outline-none lg:text-[2.5rem]">Notes</h1>
          {/* lg+ only; phones use the floating New button. The wrapper hides it: Button's inline-flex would win over `hidden`. */}
          <div className="hidden lg:block">
            <Button id="notes-new" type="button" onClick={() => openSheet(newDraft('regular'))} className="gap-1.5">
              <PlusIcon className="h-[1.1rem] w-[1.1rem]" /><span>New note</span>
            </Button>
          </div>
        </header>
        <div className="mt-5 lg:mt-6">
          <ComingUpBand
            reminders={activeReminders}
            completed={doneReminders}
            timeZone={timeZone}
            todayKey={todayKey}
            breakDays={breakDays}
            busyId={busyId}
            onToggleDone={(note, done) => { void toggleDone(note, done); }}
            onEdit={(note) => openSheet({ ...note, body: note.body ?? '', is_private: Boolean(note.is_private), originalType: note.type })}
            onAddReminder={() => openSheet(newDraft('reminder'))}
          />
        </div>
      </div>

      <div className="mt-6 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-0 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className={`${noteOpen ? 'hidden lg:block' : ''} lg:border-r lg:border-[var(--border)] lg:pr-5`}>
          <NotesList
            notes={visible}
            totalCount={regular.length}
            query={query}
            filter={filter}
            selectedId={selected?.id ?? null}
            timeZone={timeZone}
            todayKey={todayKey}
            onQuery={setQuery}
            onFilter={setFilter}
            onOpen={openNote}
            onNew={() => openSheet(newDraft('regular'))}
          />
        </div>
        <div className={`${noteOpen ? '' : 'hidden lg:block'} -mt-6 min-w-0 lg:mt-0 lg:pl-8`}>
          {selected ? (
            <div className="lg:sticky lg:top-6">
              <NoteView
                key={`${selected.id}:${viewRevision}`}
                ref={viewRef}
                note={selected}
                confirmed={confirmed.get(selected.id)}
                isListed={() => isListed(selected.id)}
                onLeaveError={() => addToast("Couldn't save your last changes", 'error')}
                timeZone={timeZone}
                focusBackOnMount={focusBackId === selected.id}
                onBack={() => closeNote()}
                onChange={(id, content) => patch(id, content)}
                onSaved={(saved) => { confirm(saved); patch(saved.id, { updated_at: saved.updated_at }); }}
                onTogglePin={(note) => { void togglePin(note); }}
                onRemind={(note, content) => openSheet({ ...note, ...content, type: 'reminder', reminder_at: null, is_private: Boolean(note.is_private), origin: 'remind', originalType: note.type })}
                onMakePrivate={makePrivate}
                onDelete={removeNote}
              />
            </div>
          ) : (
            <div className="hidden pt-1 lg:block">
              <p className="font-display text-xl text-[var(--secondary-foreground)]">Your notes will open here.</p>
              <p className="mt-2 max-w-prose text-sm leading-6 text-[var(--secondary-foreground)]">Changes save on their own as you type.</p>
            </div>
          )}
        </div>
      </div>

      {fabShown && (
        <button
          id="notes-fab"
          type="button"
          aria-label="New note"
          onClick={() => openSheet(newDraft('regular'))}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex min-h-[3.25rem] items-center gap-2 rounded-2xl bg-[var(--primary)] px-5 font-semibold text-[var(--primary-foreground)] shadow-[0_10px_24px_rgb(0_0_0_/_0.18)] transition-transform hover:bg-[var(--primary-hover)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] lg:hidden"
        >
          <PlusIcon className="h-5 w-5" />New
        </button>
      )}

      {sheet && (
        <NoteSheet
          key={sheetKey}
          draft={sheet}
          timeZone={timeZone}
          todayKey={todayKey}
          fallbackFocus={() => document.getElementById(isDesktop ? 'notes-new' : 'notes-fab') ?? document.getElementById('notes-heading')}
          onClose={() => setSheet(null)}
          onSaved={handleSheetSaved}
          onDeleted={handleSheetDeleted}
        />
      )}
    </div>
  );
}
