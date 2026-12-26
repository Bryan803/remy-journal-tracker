'use client';

import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { addTaskItem, deleteTaskItem, reorderTaskItems, updateTaskItem } from '@/actions/task-items';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { StatusMark } from '@/components/ui/StatusMark';
import { TASK_ITEM_NAME_MAX } from '@/lib/tasks/fields';
import type { TaskItem } from '@/types/database';

const MAX_TASK_ITEMS = 50;

const TEMP_PREFIX = 'adding-';
const isTemp = (item: TaskItem) => item.id.startsWith(TEMP_PREFIX);

const ICON_BASE = 'interaction-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]';
const RETRY_BUTTON = 'interaction-target min-h-11 rounded-lg px-1.5 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
const ICON_BUTTON = `${ICON_BASE} text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]`;

interface TaskItemsEditorProps {
  taskId: string;
  /** The task's sub-items, in order. */
  items: TaskItem[];
  /** Receives an updater to apply to the latest items, so answers arriving out of order cannot undo each other. */
  onChange: (update: (items: TaskItem[]) => TaskItem[]) => void;
  ref?: Ref<TaskItemsEditorHandle>;
  /** Receives a status message after a Move up / Move down, for the host's polite status region. */
  onAnnounce?: (message: string) => void;
}

export interface TaskItemsEditorHandle {
  /**
   * Adds whatever is typed in "Add an item", sends failed renames again and waits for every change on
   * its way. Null when there is nothing to save or wait for; otherwise resolves true once it all saved,
   * false when something could not (its text stays in its field).
   */
  flush: () => Promise<boolean> | null;
}

/**
 * TaskItemsEditor — a task's checklist: tick, rename, delete, reorder and add sub-items.
 *
 * Every change shows straight away and is saved in the background; one that fails is undone and
 * reported under the list. Ticking sub-items never completes the task itself.
 */
export function TaskItemsEditor({ taskId, items, onChange, ref, onAnnounce }: TaskItemsEditorProps) {
  const [text, setTextState] = useState('');
  // The same text for `flush`, which can run again before a render.
  const typed = useRef('');
  const setText = (next: string) => { typed.current = next; setTextState(next); };
  const [failedAdd, setFailedAdd] = useState<string | null>(null);
  // Renames that didn't save, per item id: the text stays in that row's field until it saves or is given up.
  const [failedRenames, setFailedRenames] = useState<ReadonlyMap<string, { name: string; was: string }>>(() => new Map());
  const dropRename = (id: string) => setFailedRenames((current) => { if (!current.has(id)) return current; const next = new Map(current); next.delete(id); return next; });
  // In list order, and only for rows still in the list.
  const renameFailures = items.filter((item) => failedRenames.has(item.id)).map((item) => ({ id: item.id, ...failedRenames.get(item.id)! }));
  // The newest name asked for per item id: an older rename that fails after it no longer matters.
  const newestName = useRef(new Map<string, string>());
  // Changes on their way to the server; closing the sheet waits for them.
  const pending = useRef(new Set<Promise<boolean>>());
  /** Keeps a change listed until it is answered. Resolves true once it saved. */
  const track = (change: Promise<boolean>): Promise<boolean> => {
    const safe = change.catch(() => false);
    pending.current.add(safe);
    void safe.then(() => pending.current.delete(safe));
    return safe;
  };
  // The newest order asked for while an order is being saved (saves go one at a time).
  const orderWanted = useRef<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const tempSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // After a delete, keyboard focus moves to the neighbouring row instead of dropping out of the sheet.
  const focusAfterDelete = useRef<number | null>(null);
  const headingId = useId();
  const addMessageId = useId();

  const doneCount = items.filter((item) => item.is_done).length;
  const canReorder = items.length > 1;
  const showMoves = reordering && canReorder;
  const saving = items.some(isTemp);

  useEffect(() => {
    const index = focusAfterDelete.current;
    if (index === null) return;
    focusAfterDelete.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>('[data-item-delete]');
    const target = buttons?.[Math.min(index, (buttons?.length ?? 0) - 1)] ?? headingRef.current;
    target?.focus();
  }, [items]);

  /** Resolves true once the item saved, false when it did not (its text goes back in the box). */
  const add = (source: string, keepFocus = true): Promise<boolean> => {
    const name = source.trim();
    if (!name) return Promise.resolve(true);
    if (items.length >= MAX_TASK_ITEMS) { setError(`A task can have up to ${MAX_TASK_ITEMS} items.`); return Promise.resolve(false); }
    setText('');
    setFailedAdd(null);
    setError(null);
    // Not when the sheet is closing: that would raise the on-screen keyboard on the way out.
    if (keepFocus) inputRef.current?.focus({ preventScroll: true });

    const now = new Date().toISOString();
    const temp: TaskItem = { id: `${TEMP_PREFIX}${tempSeq.current++}`, user_id: '', task_id: taskId, name, is_done: false, position: (items[items.length - 1]?.position ?? -1) + 1, created_at: now, updated_at: now };
    onChange((current) => [...current, temp]);

    return track(attempt(() => addTaskItem(taskId, name)).then((result) => {
      if (result.ok && result.data) {
        const created = result.data as TaskItem;
        // A server refresh may already have delivered the saved row; never show it twice.
        onChange((current) => (current.some((item) => item.id === created.id) ? current.filter((item) => item.id !== temp.id) : current.map((item) => (item.id === temp.id ? created : item))));
        return true;
      }
      onChange((current) => current.filter((item) => item.id !== temp.id));
      // Give the text back in front of anything typed since, rather than replacing it.
      setText(typed.current.trim() ? `${name} ${typed.current}` : name);
      setFailedAdd(name);
      return false;
    }));
  };

  // Closing the sheet saves what is still unsaved here, so nothing typed is silently lost.
  useImperativeHandle(ref, () => ({
    flush: () => {
      for (const failure of renameFailures) retryRename(failure.id);
      const added = typed.current.trim() ? add(typed.current, false) : null;
      if (!added && pending.current.size === 0) return null;
      return Promise.all([added ?? true, ...pending.current]).then((saved) => saved.every(Boolean));
    },
  }));

  const toggle = (item: TaskItem) => {
    const next = !item.is_done;
    setError(null);
    onChange((current) => current.map((row) => (row.id === item.id ? { ...row, is_done: next } : row)));
    void track(attempt(() => updateTaskItem(item.id, { is_done: next })).then((result) => {
      if (result.ok) return true;
      onChange((current) => current.map((row) => (row.id === item.id ? { ...row, is_done: !next } : row)));
      setError(`Couldn’t update “${item.name}”. Try again.`);
      return false;
    }));
  };

  const rename = (item: TaskItem, name: string) => {
    setError(null);
    dropRename(item.id);
    newestName.current.set(item.id, name);
    onChange((current) => current.map((row) => (row.id === item.id ? { ...row, name } : row)));
    void track(attempt(() => updateTaskItem(item.id, { name })).then((result) => {
      if (result.ok || newestName.current.get(item.id) !== name) return true;
      // The list goes back to the saved name; the row's field keeps what was typed (see ItemRow).
      setFailedRenames((current) => new Map(current).set(item.id, { name, was: item.name }));
      onChange((current) => current.map((row) => (row.id === item.id && row.name === name ? { ...row, name: item.name } : row)));
      return false;
    }));
  };

  const retryRename = (id: string) => {
    const failure = failedRenames.get(id);
    const row = items.find((candidate) => candidate.id === id);
    if (!failure || !row) { dropRename(id); return; }
    rename(row, failure.name);
  };

  const remove = (item: TaskItem, index: number) => {
    setError(null);
    focusAfterDelete.current = index;
    dropRename(item.id);
    newestName.current.delete(item.id);
    onChange((current) => current.filter((row) => row.id !== item.id));
    void track(attempt(() => deleteTaskItem(item.id)).then((result) => {
      if (result.ok) return true;
      onChange((current) => (current.some((row) => row.id === item.id) ? current : [...current.slice(0, index), item, ...current.slice(index)]));
      setError(`Couldn’t delete “${item.name}”. Try again.`);
      return false;
    }));
  };

  const move = (index: number, step: -1 | 1) => {
    const target = index + step;
    if (target < 0 || target >= items.length || saving) return;
    const before = items.map((item) => item.id);
    const after = [...before];
    [after[index], after[target]] = [after[target], after[index]];
    const inOrder = (ids: string[]) => (current: TaskItem[]) => {
      // Rows the order does not mention (added meanwhile) keep their place at the end.
      const rank = (item: TaskItem) => { const at = ids.indexOf(item.id); return at === -1 ? ids.length : at; };
      return [...current].sort((a, b) => rank(a) - rank(b));
    };
    setError(null);
    onChange(inOrder(after));
    onAnnounce?.(`${items[index].name} moved to position ${target + 1} of ${items.length}`);
    // A move made while an order is being saved waits for it: only the newest order is sent next.
    const running = orderWanted.current !== null;
    orderWanted.current = after;
    if (running) return;
    const saveOrder = async () => {
      let saved = before;
      for (;;) {
        const sent = orderWanted.current!;
        const { ok } = await attempt(() => reorderTaskItems(taskId, sent));
        if (ok && orderWanted.current !== sent) { saved = sent; continue; }
        orderWanted.current = null;
        if (ok) return true;
        onChange(inOrder(saved));
        setError('Couldn’t save the new order. Try again.');
        return false;
      }
    };
    void track(saveOrder());
  };

  const onSubmit = (event: FormEvent) => { event.preventDefault(); void add(text); };

  return (
    <section aria-labelledby={headingId}>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h3 ref={headingRef} id={headingId} tabIndex={-1} className="text-sm font-medium focus-visible:outline-none">
          Checklist
          {items.length > 0 && <span className="ml-2 font-normal tabular-nums text-[var(--muted-foreground)]">{doneCount}/{items.length}<span className="sr-only"> done</span></span>}
        </h3>
        {canReorder && (
          <button
            type="button"
            aria-pressed={reordering}
            onClick={() => setReordering((value) => !value)}
            className={`interaction-target -mr-2 min-h-11 rounded-xl px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${reordering ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'}`}
          >
            Reorder
          </button>
        )}
      </div>

      {items.length > 0 && (
        <ul ref={listRef} className="-mx-2 divide-y divide-[color-mix(in_srgb,var(--border)_70%,transparent)]">
          {items.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              pending={isTemp(item)}
              unsavedName={failedRenames.get(item.id)?.name}
              onToggle={() => toggle(item)}
              onRename={(name) => rename(item, name)}
              // The row's text was put back to the saved name (Escape, or retyped): nothing is left to retry.
              onRevert={() => dropRename(item.id)}
            >
              {showMoves ? (
                <>
                  <MoveButton label={`Move ${item.name} up`} blocked={index === 0 || saving} onClick={() => move(index, -1)} direction="up" />
                  <MoveButton label={`Move ${item.name} down`} blocked={index === items.length - 1 || saving} onClick={() => move(index, 1)} direction="down" />
                </>
              ) : (
                <button type="button" data-item-delete disabled={isTemp(item)} aria-label={`Delete item: ${item.name}`} onClick={() => remove(item, index)} className={ICON_BUTTON}>
                  <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
                </button>
              )}
            </ItemRow>
          ))}
        </ul>
      )}

      <form onSubmit={onSubmit} className={`-mx-2 flex items-center ${items.length > 0 ? 'border-t border-[color-mix(in_srgb,var(--border)_70%,transparent)]' : ''}`}>
        <span aria-hidden="true" className="pointer-events-none flex h-11 w-11 shrink-0 items-center justify-center text-[var(--muted-foreground)]">
          <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 3.5v9M3.5 8h9" /></svg>
        </span>
        <input
          ref={inputRef}
          value={text}
          onChange={(event) => { setText(event.target.value); if (error) setError(null); }}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void add(text); } }}
          aria-label="Add an item"
          aria-describedby={error || failedAdd !== null ? addMessageId : undefined}
          placeholder="Add an item…"
          maxLength={TASK_ITEM_NAME_MAX}
          enterKeyHint="done"
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-transparent px-1.5 text-[var(--foreground)] caret-[var(--primary)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
        />
        {text.trim() && (
          <button type="submit" className="interaction-target ml-1 mr-2 min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]">
            Add
          </button>
        )}
      </form>

      {(error || failedAdd !== null || renameFailures.length > 0) && (
        <div id={addMessageId} className="mt-1 grid">
          {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
          {renameFailures.map((failure) => (
            <p key={failure.id} role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--danger)]">
              <span>Couldn’t rename “{failure.was}”. Your text is still there.</span>
              <button type="button" onClick={() => retryRename(failure.id)} className={RETRY_BUTTON}>Retry</button>
            </p>
          ))}
          {failedAdd !== null && (
            <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--danger)]">
              <span>That item didn’t save. Your text is back in the box.</span>
              <button type="button" onClick={() => { void add(text); }} className={RETRY_BUTTON}>Retry</button>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Runs a server action; a thrown error (offline, expired session) counts as a failed save. */
async function attempt<T>(run: () => Promise<{ data?: T | null; error: unknown }>): Promise<{ ok: boolean; data: T | null }> {
  try {
    const result = await run();
    return { ok: !result.error, data: result.data ?? null };
  } catch {
    return { ok: false, data: null };
  }
}

function ItemRow({ item, pending, unsavedName, onToggle, onRename, onRevert, children }: { item: TaskItem; pending: boolean; unsavedName?: string; onToggle: () => void; onRename: (name: string) => void; onRevert: () => void; children: ReactNode }) {
  const [draft, setDraft] = useState(item.name);
  const [seenName, setSeenName] = useState(item.name);
  // A rename that didn't save puts the list back to the saved name but keeps the typed text here.
  if (item.name !== seenName) { setSeenName(item.name); setDraft(unsavedName ?? item.name); }

  const commit = () => {
    const name = draft.trim();
    if (!name) { setDraft(item.name); onRevert(); return; }
    if (name !== draft) setDraft(name);
    if (name !== item.name) onRename(name);
    else onRevert();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur(); }
    else if (event.key === 'Escape' && draft !== item.name) { event.stopPropagation(); setDraft(item.name); onRevert(); }
  };

  return (
    <li aria-busy={pending || undefined} className={`flex items-start transition-opacity duration-200 motion-reduce:transition-none ${pending ? 'opacity-60' : ''}`}>
      <button
        type="button"
        disabled={pending}
        aria-label={item.is_done ? `Mark ${item.name} not done` : `Mark ${item.name} done`}
        onClick={onToggle}
        className={`${ICON_BASE} hover:bg-[var(--secondary)] ${item.is_done ? 'text-[var(--primary-text)]' : 'text-[var(--muted-foreground)]'}`}
      >
        <StatusMark done={item.is_done} size={20} />
      </button>
      <AutoTextarea
        value={draft}
        disabled={pending}
        aria-label={`Item: ${item.name}`}
        maxLength={TASK_ITEM_NAME_MAX}
        enterKeyHint="done"
        onChange={(event) => setDraft(event.target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className={`min-h-11 min-w-0 flex-1 rounded-xl bg-transparent px-1.5 py-2.5 leading-6 caret-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${item.is_done ? 'text-[var(--muted-foreground)] line-through decoration-[color-mix(in_srgb,var(--muted-foreground)_55%,transparent)]' : 'text-[var(--foreground)]'}`}
      />
      {children}
    </li>
  );
}

/** Stays focusable at the ends of the list (aria-disabled, not disabled) so repeated presses never drop focus. */
function MoveButton({ label, blocked, onClick, direction }: { label: string; blocked: boolean; onClick: () => void; direction: 'up' | 'down' }) {
  return (
    <button type="button" aria-label={label} aria-disabled={blocked || undefined} onClick={() => { if (!blocked) onClick(); }} className={`${ICON_BASE} text-[var(--muted-foreground)] ${blocked ? 'cursor-default opacity-40' : 'hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'}`}>
      <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={direction === 'up' ? 'M8 12.5v-9M4 7.5l4-4 4 4' : 'M8 3.5v9M4 8.5l4 4 4-4'} />
      </svg>
    </button>
  );
}
