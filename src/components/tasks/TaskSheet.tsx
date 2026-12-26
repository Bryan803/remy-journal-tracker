'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { deleteTask, updateTask, type TaskInput } from '@/actions/tasks';
import { ScheduleSection } from '@/components/tasks/ScheduleSection';
import { TaskFieldsEditor, type TaskFieldsValue } from '@/components/tasks/TaskFieldsEditor';
import { TaskItemsEditor, type TaskItemsEditorHandle } from '@/components/tasks/TaskItemsEditor';
import { Button, ConfirmModal, Sheet, useToast } from '@/components/ui';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { TASK_NOTE_MAX, type TaskPriority } from '@/lib/tasks/fields';
import type { ListTask, ListTaskStatus } from '@/lib/tasks/list';
import { useAnnouncer } from '@/lib/ui/announcer';
import type { DayTask } from '@/types/database';

interface TaskSheetProps {
  task: ListTask;
  status: ListTaskStatus;
  /** Today in the profile time zone. */
  todayKey: string;
  onClose: () => void;
  /** The task after a change made here (fields, sub-items or its day), for the list behind the sheet. */
  onChanged: (task: ListTask) => void;
  onDeleted: (id: string) => void;
  /** Where focus goes on close when the row that opened the sheet no longer exists. */
  fallbackFocus?: RefObject<HTMLElement | null>;
  /**
   * The task's place in the open list, when it can be moved from here (open, saved, whole list shown).
   * `locked` while the list is mid-save, as for dragging. Leave out to hide Move up / Move down.
   */
  position?: { index: number; count: number; locked: boolean };
  /** Moves the task one place up (-1) or down (1) in the open list. */
  onMove?: (step: -1 | 1) => void;
}

/** The editable fields as the server stores them. */
interface Fields { name: string; note: string | null; due_date: string | null; tags: string[]; priority: TaskPriority }
type FieldKey = keyof Fields;
const ALL_FIELDS: FieldKey[] = ['name', 'note', 'due_date', 'tags', 'priority'];

const fieldsOf = (task: ListTask): Fields => ({ name: task.name, note: task.note ?? null, due_date: task.due_date ?? null, tags: task.tags ?? [], priority: task.priority ?? 'normal' });
const same = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? a.join('\n') === b.join('\n') : a === b);
const LINK_BUTTON = 'interaction-target min-h-11 rounded-lg px-1.5 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
/** How long a close-time save may take before "Close without saving" is offered. */
const CLOSE_WAIT_MS = 8000;
const shortDate = (dateKey: string) => formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * TaskSheet — one task opened from the list: name, note, checklist, due date, priority, tags, its
 * day, and delete. Bottom sheet on phones, side drawer from lg (the shared Sheet).
 *
 * There is no Save button: the name and note save when you leave them, everything else as you change
 * it, and closing saves whatever is still being typed. A save that fails keeps what you entered and
 * offers Retry.
 */
export function TaskSheet({ task, status, todayKey, onClose, onChanged, onDeleted, fallbackFocus, position, onMove }: TaskSheetProps) {
  const { addToast } = useToast();
  // Inside the dialog, since aria-modal hides the page's own status region: moves made here are announced here.
  const [announcement, announce] = useAnnouncer();
  const [value, setValue] = useState<TaskFieldsValue>(() => { const fields = fieldsOf(task); return { ...fields, note: fields.note ?? '', due_date: fields.due_date ?? '', effort: '' }; });
  // Fields whose last save failed; the alert shows while any of them is still unsaved.
  const [failed, setFailed] = useState<ReadonlySet<FieldKey>>(() => new Set());
  // Closing waits for its save: 'saving' while it is on its way, 'blocked' when it could not finish.
  const [closing, setClosing] = useState<'idle' | 'saving' | 'blocked'>('idle');
  // Set when a close-time save has taken longer than CLOSE_WAIT_MS, so the way out is offered.
  const [slowClose, setSlowClose] = useState(false);
  // Set when closing could not save a checklist change.
  const [itemUnsaved, setItemUnsaved] = useState(false);
  const itemsRef = useRef<TaskItemsEditorHandle>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);

  // What the server has confirmed: only a difference from this is sent.
  const [baseline] = useState(() => ({ current: fieldsOf(task) }));
  // What is in the fields right now, for saves that run after later edits.
  const typed = useRef(value);
  // Saves run one at a time, in order, so an older answer can never land on top of a newer one.
  const queue = useRef<Promise<boolean> | null>(null);
  const closingNow = useRef(false);
  // The newest task and callbacks, for answers that arrive after later changes (or after closing).
  const latest = useRef({ task, onChanged });
  const mounted = useRef(true);
  useEffect(() => { latest.current = { task, onChanged }; });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Focus starts on the sheet itself, not a text field, so opening never raises the on-screen keyboard.
  const topRef = useRef<HTMLDivElement>(null);

  const patchTask = (update: (current: ListTask) => ListTask) => {
    const next = update(latest.current.task);
    latest.current = { ...latest.current, task: next };
    latest.current.onChanged(next);
  };

  const noteOver = value.note!.trim().length - TASK_NOTE_MAX;

  /** The changed fields among `keys`, cleaned as the server would; an empty name or an over-long note is left out. */
  const changes = (current: TaskFieldsValue, keys: FieldKey[]): Partial<Fields> => {
    const note = current.note!.trim();
    const cleaned: Partial<Fields> = { due_date: current.due_date || null, tags: current.tags, priority: current.priority };
    if (current.name.trim()) cleaned.name = current.name.trim();
    if (note.length <= TASK_NOTE_MAX) cleaned.note = note || null;
    const patch: Partial<Fields> = {};
    for (const key of keys) if (key in cleaned && !same(cleaned[key], baseline.current[key])) Object.assign(patch, { [key]: cleaned[key] });
    return patch;
  };

  /**
   * Runs after any save already on its way; starts at once when none is (so a tap sends straight away).
   * A job that throws counts as not saved and never breaks the chain for the saves after it.
   */
  const enqueue = (job: () => Promise<boolean>) => {
    const safe = () => job().catch(() => false);
    const next = queue.current ? queue.current.then(safe) : safe();
    queue.current = next;
    void next.then(() => { if (queue.current === next) queue.current = null; });
    return next;
  };

  /**
   * Saves `keys` from what is typed when its turn comes. Resolves true when nothing among them is
   * left unsaved (a change that cannot be saved, such as an over-long note, is not counted here).
   */
  const save = (keys: FieldKey[]) => enqueue(async () => {
    const patch = changes(typed.current, keys);
    const sent = Object.keys(patch) as FieldKey[];
    // A field with nothing to send (put back as it was, or not savable as typed) is no longer a failed save.
    const unsent = keys.filter((key) => !(key in patch));
    if (unsent.length && mounted.current) setFailed((current) => (unsent.some((key) => current.has(key)) ? new Set([...current].filter((key) => !unsent.includes(key))) : current));
    if (sent.length === 0) return true;
    let saved: Partial<Fields> | null = null;
    try {
      const result = await updateTask(task.id, patch as Partial<TaskInput>);
      if (!result.error && result.data) saved = result.data;
    } catch { saved = null; }
    if (saved) {
      const stored = saved;
      Object.assign(baseline.current, patch);
      patchTask((item) => { const next = { ...item }; for (const key of sent) Object.assign(next, { [key]: stored[key] !== undefined ? stored[key] : patch[key] }); return next; });
      if (mounted.current) setFailed((current) => { const next = new Set(current); for (const key of sent) next.delete(key); return next; });
      return true;
    }
    if (mounted.current) setFailed((current) => new Set([...current, ...sent]));
    else addToast(`Couldn’t save your changes to “${baseline.current.name}”. Open it and try again.`, 'error');
    return false;
  });

  const onFieldsChange = (next: TaskFieldsValue) => {
    const previous = typed.current;
    typed.current = next;
    setValue(next);
    // The name and note wait until you leave them; the rest saves on change, only what this change touched.
    const touched = (['due_date', 'tags', 'priority'] as const).filter((key) => !same(next[key], previous[key]));
    if (touched.length) void save([...touched]);
  };

  const onCommit = (field: 'name' | 'note') => {
    if (field === 'name' && !typed.current.name.trim()) {
      typed.current = { ...typed.current, name: baseline.current.name };
      setValue(typed.current);
    }
    void save([field]);
  };

  const retry = () => { if (closing === 'blocked') setClosing('idle'); void save(ALL_FIELDS); };

  /** Saves whatever is unsaved, waiting for saves already on their way, and closes only once it all saved. */
  const close = async () => {
    if (closingNow.current) return;
    const noteFits = typed.current.note!.trim().length <= TASK_NOTE_MAX;
    // Unsaved checklist changes go first (null when there are none).
    let itemSave = itemsRef.current?.flush() ?? null;
    // Nothing to save and nothing on its way: close straight away.
    if (!itemSave && !queue.current && noteFits && Object.keys(changes(typed.current, ALL_FIELDS)).length === 0) { onClose(); return; }
    closingNow.current = true;
    setClosing('saving');
    setSlowClose(false);
    setItemUnsaved(false);
    // A save that has not answered after a while must not trap you: offer to close without it.
    const slow = setTimeout(() => { if (mounted.current) setSlowClose(true); }, CLOSE_WAIT_MS);
    let ok = true;
    try {
      // Repeats only if something new was typed while the last save was on its way.
      for (let round = 0; round < 5 && ok; round++) {
        ok = await save(ALL_FIELDS);
        if (Object.keys(changes(typed.current, ALL_FIELDS)).length === 0) break;
      }
      // Again if the checklist changed while its last save was on its way.
      for (let round = 0; itemSave && round < 5 && await itemSave; round++) itemSave = itemsRef.current?.flush() ?? null;
      const itemOk = !itemSave;
      if (!itemOk && mounted.current) setItemUnsaved(true);
      ok = ok && itemOk;
    } finally {
      clearTimeout(slow);
      closingNow.current = false;
    }
    if (!mounted.current) return;
    setSlowClose(false);
    const unsaved = Object.keys(changes(typed.current, ALL_FIELDS)).length > 0;
    const noteTooLong = typed.current.note!.trim().length > TASK_NOTE_MAX;
    if (ok && !unsaved && !noteTooLong) { setClosing('idle'); onClose(); return; }
    setClosing('blocked');
  };
  const requestClose = () => { void close(); };

  // Only fields that failed and still differ from what the server has keep the alert up.
  const unsavedNow = changes(value, ALL_FIELDS);
  const saveFailed = [...failed].some((key) => key in unsavedNow);
  // Blocked for any reason (a failure, a note too long, or typing that outran every save), or a save that is slow to answer.
  const leaveMessage = closing === 'blocked' && (saveFailed || itemUnsaved || noteOver > 0 || Object.keys(unsavedNow).length > 0)
    ? (noteOver > 0 && !saveFailed ? 'The note is too long to save.' : 'Closing now loses the unsaved change.')
    : closing === 'saving' && slowClose ? 'Still saving. Closing now may lose the change.' : null;

  const remove = async () => {
    setDeleting(true);
    setDeleteFailed(false);
    let ok = false;
    try { ok = !(await deleteTask(task.id)).error; } catch { ok = false; }
    setDeleting(false);
    setConfirmDelete(false);
    if (ok) onDeleted(task.id);
    else setDeleteFailed(true);
  };

  const move = (step: -1 | 1) => {
    if (!position || !onMove || position.locked) return;
    const to = position.index + step;
    if (to < 0 || to >= position.count) return;
    onMove(step);
    announce(`${task.name} moved to position ${to + 1} of ${position.count}`);
  };

  const onDayChange = (dayTask: DayTask | null) => patchTask((item) => ({
    ...item,
    dayTask,
    // Taking a finished task off its day keeps it done: the completion moves onto the task itself.
    completed_at: dayTask === null && item.dayTask && status.done ? item.dayTask.completed_at ?? item.dayTask.submitted_at ?? new Date().toISOString() : item.completed_at,
  }));

  return (
    <>
      <Sheet
        title="Task"
        label={`Task: ${task.name}`}
        onClose={requestClose}
        initialFocusRef={topRef}
        fallbackFocus={fallbackFocus}
        // The delete confirm layered above owns Escape and outside clicks while it is open.
        dismissible={!confirmDelete}
        footer={
          <div className="grid gap-2">
            {saveFailed && (
              <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--danger)]">
                <span>That change didn’t save. What you entered is still here.</span>
                <button type="button" onClick={retry} className={LINK_BUTTON}>Retry</button>
              </p>
            )}
            {/* Always mounted so screen readers announce the way out when it appears. */}
            <div role="status" className="empty:hidden">
              {leaveMessage && (
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--muted-foreground)]">
                  <span>{leaveMessage}</span>
                  <button type="button" onClick={onClose} className={`${LINK_BUTTON} text-[var(--foreground)]`}>Close without saving</button>
                </p>
              )}
            </div>
            {deleteFailed && <p role="alert" className="text-sm text-[var(--danger)]">Couldn’t delete this task. Try again.</p>}
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" className="!text-[var(--danger)]" disabled={closing === 'saving'} onClick={() => setConfirmDelete(true)}>Delete</Button>
              <Button type="button" className="flex-1" isLoading={closing === 'saving'} onClick={requestClose}>{closing === 'saving' ? 'Saving…' : 'Done'}</Button>
            </div>
          </div>
        }
      >
        <div ref={topRef} tabIndex={-1} className="grid grid-cols-1 gap-5 focus-visible:outline-none">
          {status.done && (
            <p className="text-sm leading-6 text-[var(--muted-foreground)]">Done{status.completedOn ? ` on ${shortDate(status.completedOn)}` : ''}</p>
          )}
          <TaskFieldsEditor
            idPrefix={`task-${task.id}`}
            notepad
            value={value}
            onChange={onFieldsChange}
            onCommit={onCommit}
            errors={noteOver > 0 ? { note: `Notes can be up to ${TASK_NOTE_MAX.toLocaleString('en-GB')} characters. Shorten this one by ${noteOver.toLocaleString('en-GB')} to save it.` } : undefined}
          >
            <TaskItemsEditor ref={itemsRef} taskId={task.id} items={task.items} onChange={(update) => patchTask((item) => ({ ...item, items: update(item.items) }))} onAnnounce={announce} />
          </TaskFieldsEditor>
          {position && onMove && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--border)] pt-4">
              <p className="text-sm text-[var(--muted-foreground)] tabular-nums">Position {position.index + 1} of {position.count}</p>
              <div className="flex gap-1">
                <MoveButton direction="up" blocked={position.locked || position.index === 0} onClick={() => move(-1)} />
                <MoveButton direction="down" blocked={position.locked || position.index === position.count - 1} onClick={() => move(1)} />
              </div>
            </div>
          )}
          <p role="status" aria-live="polite" data-testid="task-sheet-status" className="sr-only">{announcement}</p>
          <div className="border-t border-[var(--border)] pt-4">
            <ScheduleSection task={task} status={status} todayKey={todayKey} onChange={onDayChange} />
          </div>
        </div>
      </Sheet>
      <ConfirmModal
        open={confirmDelete}
        title="Delete this task?"
        pending={deleting}
        onConfirm={() => { void remove(); }}
        onClose={() => setConfirmDelete(false)}
      >
        “{task.name}” will be removed from Tasks.
        {task.dayTask && <> It is scheduled for {shortDate(task.dayTask.task_date)}, so it will be removed from that day too.</>}
      </ConfirmModal>
    </>
  );
}

/** Stays focusable when it cannot move (aria-disabled, not disabled), so repeated presses never drop focus. */
function MoveButton({ direction, blocked, onClick }: { direction: 'up' | 'down'; blocked: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={blocked || undefined}
      onClick={() => { if (!blocked) onClick(); }}
      className={`interaction-target inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${blocked ? 'cursor-default text-[var(--muted-foreground)] opacity-50' : 'text-[var(--foreground)] hover:bg-[var(--secondary)]'}`}
    >
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={direction === 'up' ? 'M8 12.5v-9M4 7.5l4-4 4 4' : 'M8 3.5v9M4 8.5l4 4 4-4'} />
      </svg>
      {direction === 'up' ? 'Move up' : 'Move down'}
    </button>
  );
}
