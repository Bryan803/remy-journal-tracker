'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import { createTask, createTasks, importTasks, reorderTasks, setTaskCompleted } from '@/actions/tasks';
import { DoneSection } from '@/components/tasks/DoneSection';
import { QuickAdd } from '@/components/tasks/QuickAdd';
import { TaskImportModal, type ImportItem } from '@/components/tasks/TaskImportModal';
import { TaskList } from '@/components/tasks/TaskList';
import { TaskSheet } from '@/components/tasks/TaskSheet';
import { TasksMenu } from '@/components/tasks/TasksMenu';
import { useToast } from '@/components/ui';
import { getListTaskStatus, splitListTasks, type ListTask } from '@/lib/tasks/list';
import { serializeTaskList, type TaskListFormat } from '@/lib/tasks/io';
import { useAnnouncer } from '@/lib/ui/announcer';
import { focusedRow, moveFocusOffRow } from '@/lib/ui/focus';
import type { Task } from '@/types/database';

export interface TasksViewProps {
  tasks: ListTask[];
  todayKey: string;
  timeZone: string;
  /** Break day keys: they never count toward Late badges. */
  breakDays?: readonly string[];
  /** From `?task=<id>` (e.g. a Home row): that task's sheet opens on load, if the task exists. */
  initialOpenTaskId?: string | null;
}

/** How long a ticked row stays in place, showing its done mark, before it moves to Done. */
export const DONE_PAUSE_MS = 1000;

const asListTask = (task: Task): ListTask => ({ ...task, items: [], dayTask: null });

/**
 * What a task looks like once ticked or un-ticked, before the server has answered. Mirrors what
 * `setTaskCompleted` does: an unlinked task toggles `completed_at`; a linked yes/no task completes
 * its day task today (a day task scheduled for later moves to today first).
 */
function withDone(task: ListTask, done: boolean, todayKey: string, timeZone: string): ListTask {
  if (getListTaskStatus(task, todayKey, timeZone).done === done) return task;
  const now = new Date().toISOString();
  if (!task.dayTask) return { ...task, completed_at: done ? now : null };
  const dayTask = done
    ? { ...task.dayTask, completed_at: now, state_date: todayKey, task_date: task.dayTask.task_date > todayKey ? todayKey : task.dayTask.task_date }
    : { ...task.dayTask, completed_at: null, submitted_at: null, state_date: undefined };
  return { ...task, completed_at: null, dayTask };
}

/** Open rows in a new order: rows the order does not know (just added, just un-ticked) keep their rank order above it. */
function inOrder(open: ListTask[], order: string[]): ListTask[] {
  const place = new Map(order.map((id, index) => [id, index]));
  const moved = open.filter((task) => place.has(task.id)).sort((a, b) => place.get(a.id)! - place.get(b.id)!);
  return [...open.filter((task) => !place.has(task.id)), ...moved];
}

/** Adds rows the list does not have yet, without disturbing the ones a server refresh already delivered. */
const mergeNew = (current: ListTask[], created: Task[]): ListTask[] => {
  const known = new Set(current.map((task) => task.id));
  return [...created.filter((task) => !known.has(task.id)).map(asListTask), ...current];
};

export function TasksView({ tasks, todayKey, timeZone, breakDays, initialOpenTaskId = null }: TasksViewProps) {
  const { addToast } = useToast();
  // `saved` follows the server: every action revalidates the page, and the fresh `tasks` prop replaces it.
  const [saved, setSaved] = useState(tasks);
  const [seenTasks, setSeenTasks] = useState(tasks);
  if (tasks !== seenTasks) { setSeenTasks(tasks); setSaved(tasks); }

  // Optimistic layers kept apart from `saved`, so a server refresh mid-flight cannot drop them.
  const [adding, setAdding] = useState<ListTask[]>([]);
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  // Per row with a tick on its way: the done state the latest tap asked for.
  const tickWanted = useRef(new Map<string, boolean>());
  // Rows just ticked: they stay in the open list, shown done, until their pause runs out.
  const [holding, setHolding] = useState<ReadonlySet<string>>(new Set());
  const holdTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const tempSeq = useRef(0);
  // Ids whose origin is known (there before an add started, or returned by an add or import). A row a
  // refresh delivers that is not among them may be an add still waiting for its answer; see `shownAdding`.
  const [knownIds, setKnownIds] = useState<ReadonlySet<string>>(() => new Set(tasks.map((task) => task.id)));
  const markKnown = (ids: string[]) => setKnownIds((current) => new Set([...current, ...ids]));
  // A new order being saved: the open ids, top to bottom. Applied over `saved` until the server has answered.
  const [order, setOrder] = useState<string[] | null>(null);
  // The newest move, the newest move sent, and whether a save is on its way (saves go one at a time).
  const orderSeq = useRef(0);
  const sentSeq = useRef(0);
  const orderSaving = useRef(false);
  const [orderRound, setOrderRound] = useState(0);

  // The task shown in the sheet. It reads and writes `saved`; a task that is gone closes the sheet.
  const [openTaskId, setOpenTaskId] = useState<string | null>(initialOpenTaskId);
  const openTask = openTaskId === null ? undefined : saved.find((task) => task.id === openTaskId);
  if (openTaskId !== null && !openTask) setOpenTaskId(null);
  // Once the sheet closes (or a `?task=` id was unknown), drop the param in place, as NotesWorkspace does for
  // `?note=`: no new history entry, no server round trip, and refresh or Back does not reopen the sheet.
  useEffect(() => {
    if (openTaskId !== null) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('task')) return;
    url.searchParams.delete('task');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [openTaskId]);
  // Where focus lands when the sheet closes and its row no longer exists (the task was deleted).
  const titleRef = useRef<HTMLHeadingElement>(null);

  // One polite status region for the page: adds, ticks and the tag filter (drag moves are announced by dnd-kit).
  const [announcement, announce] = useAnnouncer();

  const [importOpen, setImportOpen] = useState(false);
  const [importKey, setImportKey] = useState(0);
  const [importing, startImport] = useTransition();

  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const pendingIds = useMemo(() => new Set(adding.map((task) => task.id)), [adding]);
  const { open, done, doneCount } = useMemo(() => {
    // A refresh can deliver a saved row before its add has answered: that row stands in for one
    // temporary row of the same name, so it never shows twice.
    const unclaimed = new Map<string, number>();
    if (adding.length) for (const task of saved) if (!knownIds.has(task.id)) unclaimed.set(task.name, (unclaimed.get(task.name) ?? 0) + 1);
    const shownAdding = adding.filter((task) => {
      const count = unclaimed.get(task.name) ?? 0;
      if (count > 0) unclaimed.set(task.name, count - 1);
      return count === 0;
    });
    const shown = [...shownAdding, ...saved.map((task) => (ticks.has(task.id) ? withDone(task, ticks.get(task.id)!, todayKey, timeZone) : task))];
    // A held row keeps its place among the open rows (by rank, as `splitListTasks` sorts them), shown done.
    const held = shown.filter((task) => holding.has(task.id));
    const rest = held.length ? shown.filter((task) => !holding.has(task.id)) : shown;
    const split = splitListTasks(rest, todayKey, timeZone);
    const openRows = held.length ? [...split.open, ...held].sort((a, b) => a.rank - b.rank) : split.open;
    const doneCount = rest.length - split.open.length;
    return { open: order ? inOrder(openRows, order) : openRows, done: split.done, doneCount };
  }, [adding, saved, knownIds, ticks, holding, order, todayKey, timeZone]);

  // Tag filter: single-select over the tags on open tasks. A tag nobody carries any more falls back to All.
  const allTags = useMemo(() => [...new Set(open.flatMap((task) => task.tags ?? []))].sort(), [open]);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const activeTag = tagFilter !== null && allTags.includes(tagFilter) ? tagFilter : null;
  const visible = activeTag ? open.filter((task) => task.tags?.includes(activeTag)) : open;
  // Reorder sends exactly the ids shown and the server wants the full open set, so a narrowed list cannot reorder.
  const filterActive = activeTag !== null;

  // The server only accepts exactly its own open ids, so no reordering while a row is being added or ticked.
  const reorderLocked = adding.length > 0 || ticks.size > 0 || holding.size > 0;

  /** Ends a row's pause early (un-ticked, or its tick failed). Returns whether it was holding. */
  const release = (id: string): boolean => {
    const timer = holdTimers.current.get(id);
    if (timer === undefined) return false;
    clearTimeout(timer);
    holdTimers.current.delete(id);
    setHolding((current) => { const next = new Set(current); next.delete(id); return next; });
    return true;
  };

  /** Keeps a just-ticked row in place for `DONE_PAUSE_MS` so its done mark is seen, then lets it move to Done. */
  const hold = (id: string) => {
    release(id);
    setHolding((current) => new Set(current).add(id));
    holdTimers.current.set(id, setTimeout(() => {
      holdTimers.current.delete(id);
      // The row leaves its list now: keep keyboard focus in the list it left.
      moveFocusOffRow(focusedRow(id), () => titleRef.current);
      setHolding((current) => { const next = new Set(current); next.delete(id); return next; });
    }, DONE_PAUSE_MS));
  };

  useEffect(() => {
    const timers = holdTimers.current;
    return () => { for (const timer of timers.values()) clearTimeout(timer); timers.clear(); };
  }, []);

  const add = async (names: string[]): Promise<{ error: Error | null }> => {
    // Optimistic rows rank above everything already shown, first name on top.
    const top = Math.min(0, ...saved.map((task) => task.rank), ...adding.map((task) => task.rank));
    const now = new Date().toISOString();
    const temps = names.map((name, index): ListTask => ({
      id: `adding-${tempSeq.current++}`, user_id: '', name, effort: null, due_date: null, tags: [], priority: 'normal',
      rank: top - names.length + index, is_manually_ranked: false, note: null, completed_at: null, created_at: now, updated_at: now, items: [], dayTask: null,
    }));
    setAdding((current) => [...temps, ...current]);
    markKnown(saved.map((task) => task.id));
    // New tasks have no tags, so a tag filter would hide them: go back to All so the add is visible.
    setTagFilter(null);

    let created: Task[] | null = null;
    let failure: Error | null = null;
    try {
      const result = names.length === 1 ? await createTask({ name: names[0] }) : await createTasks(names);
      if (result.error || !result.data) failure = new Error(result.error?.message ?? 'Could not add the task.');
      else created = Array.isArray(result.data) ? result.data : [result.data];
    } catch (error) {
      failure = error instanceof Error ? error : new Error('Could not add the task.');
    }

    setAdding((current) => current.filter((task) => !temps.includes(task)));
    if (created) {
      const rows = created;
      setSaved((current) => mergeNew(current, rows));
      markKnown(rows.map((task) => task.id));
      announce(names.length === 1 ? `Added “${names[0]}”` : `Added ${names.length} tasks`);
    }
    return { error: failure };
  };

  const toggle = async (task: ListTask, nextDone: boolean) => {
    if (nextDone) {
      // The row stays put, shown done, for a moment; it (and focus, if on it) moves once the pause ends.
      hold(task.id);
      announce(`Moved to Done: ${task.name}`);
    } else if (release(task.id)) {
      // Un-ticked during its pause: it never left, so focus stays where it is.
      announce(`Kept in Tasks: ${task.name}`);
    } else {
      // The row leaves the Done list at once: keep keyboard focus in the list it left.
      moveFocusOffRow(focusedRow(task.id), () => titleRef.current);
      announce(`Moved back to Tasks: ${task.name}`);
    }
    setTicks((current) => new Map(current).set(task.id, nextDone));
    // Taps on one row go to the server one at a time: a tap made while an earlier one is on its way
    // only updates what the row should end up as, and is sent (if still needed) once that is answered.
    const running = tickWanted.current.has(task.id);
    tickWanted.current.set(task.id, nextDone);
    if (running) return;

    // No tap was on its way, so `task` is the row as the server has it.
    let serverDone = getListTaskStatus(task, todayKey, timeZone).done;
    let ok = true;
    while (ok && tickWanted.current.get(task.id) !== serverDone) {
      const target = tickWanted.current.get(task.id)!;
      try { ok = !(await setTaskCompleted(task.id, target)).error; } catch { ok = false; }
      if (ok) {
        serverDone = target;
        setSaved((current) => current.map((item) => (item.id === task.id ? withDone(item, target, todayKey, timeZone) : item)));
      }
    }
    // A failure drops any tap still waiting: the row goes back to what the server has.
    tickWanted.current.delete(task.id);
    setTicks((current) => { const next = new Map(current); next.delete(task.id); return next; });
    if (!ok) {
      // The row goes back to what the server has; a pause still running has nothing left to show.
      release(task.id);
      addToast(`Couldn’t update “${task.name}”. Try again.`, 'error');
    }
  };

  const reorder = (orderedIds: string[]) => {
    if (reorderLocked) return;
    orderSeq.current += 1;
    setOrder(orderedIds);
  };

  // Sends the newest move once no save, add or tick is on its way. The ids are taken from what the
  // server has confirmed at that moment, so a move queued behind another still matches the server's
  // open set even if tasks were added or ticked meanwhile. One save at a time, so a quick second move
  // can never reach the server before the first.
  useEffect(() => {
    if (!order || orderSaving.current || sentSeq.current === orderSeq.current || adding.length > 0 || ticks.size > 0 || holding.size > 0) return;
    const seq = orderSeq.current;
    sentSeq.current = seq;
    orderSaving.current = true;
    const ids = inOrder(splitListTasks(saved, todayKey, timeZone).open, order).map((task) => task.id);
    void (async () => {
      let ok = false;
      try { ok = !(await reorderTasks(ids)).error; } catch { ok = false; }
      orderSaving.current = false;
      // The server ranks the open tasks 0, 1, 2… in the order sent; `saved` takes the same ranks.
      if (ok) setSaved((current) => current.map((task) => { const rank = ids.indexOf(task.id); return rank < 0 ? task : { ...task, rank }; }));
      // Only the latest move settles the optimistic order; an older answer must not undo a newer move.
      if (orderSeq.current === seq) setOrder(null);
      if (!ok) addToast('Couldn’t save the new order. Try again.', 'error');
      setOrderRound((round) => round + 1);
    })();
  }, [order, orderRound, saved, adding.length, ticks.size, holding.size, todayKey, timeZone, addToast]);

  // Move up / Move down in the sheet: the keyboard and pointer alternative to dragging, through the same
  // reorder path (and the same locks). Offered for open, saved tasks while the whole list is shown.
  const openIds = open.map((task) => task.id);
  const sheetIndex = openTask && !filterActive && !pendingIds.has(openTask.id) ? openIds.indexOf(openTask.id) : -1;
  const sheetPosition = sheetIndex >= 0 && openIds.length > 1 ? { index: sheetIndex, count: openIds.length, locked: reorderLocked } : undefined;
  const moveOpenTask = (step: -1 | 1) => {
    const to = sheetIndex + step;
    if (sheetIndex < 0 || to < 0 || to >= openIds.length) return;
    reorder(arrayMove(openIds, sheetIndex, to));
  };

  const filterBy = (tag: string | null) => {
    setTagFilter(tag);
    const count = tag ? open.filter((task) => task.tags?.includes(tag)).length : 0;
    announce(tag ? `Showing ${count} task${count === 1 ? '' : 's'} tagged ${tag}` : 'Showing all tasks');
  };

  const exportTasks = (format: TaskListFormat) => {
    const rows = open.filter((task) => !pendingIds.has(task.id));
    const text = serializeTaskList(rows.map((task) => ({ name: task.name, effort: task.effort, priority: task.priority, due_date: task.due_date, tags: task.tags })), format);
    const blob = new Blob([text], { type: format === 'csv' ? 'text/csv' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `remy-tasks.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const runImport = (items: ImportItem[]) => startImport(async () => {
    const result = await importTasks(items);
    if (result.error || !result.data) { addToast(result.error?.message ?? 'Could not import the tasks.', 'error'); return; }
    const { inserted, skipped, invalid, tasks: rows } = result.data;
    if (rows.length) { setSaved((current) => mergeNew(current, [...rows].sort((a, b) => a.rank - b.rank))); markKnown(rows.map((task) => task.id)); }
    setImportOpen(false);
    addToast(`Imported ${inserted} new · ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped · ${invalid} invalid.`, 'success');
  });

  const nothingToExport = open.length === 0;

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-2">
        <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight focus-visible:outline-none">Tasks</h1>
        <TasksMenu canExport={!nothingToExport} onExport={exportTasks} onImport={() => { setImportKey((key) => key + 1); setImportOpen(true); }} />
      </header>

      <QuickAdd onAdd={add} placeholder="Add a task…" autoFocusDesktop />

      {allTags.length > 0 && (
        <div role="group" aria-label="Filter by tag" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 pt-1">
          {[null, ...allTags].map((tag) => (
            <button
              key={tag ?? 'all'}
              type="button"
              aria-pressed={activeTag === tag}
              onClick={() => filterBy(tag)}
              className={`interaction-target min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${activeTag === tag ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}
            >
              {tag ? `#${tag}` : 'All'}
            </button>
          ))}
        </div>
      )}

      {open.length > 0 && visible.length === 0 ? (
        <p className="text-balance px-4 py-12 text-center text-sm leading-6 text-[var(--muted-foreground)]">No open tasks with this tag.</p>
      ) : open.length > 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-1.5 py-1 sm:px-2.5">
          <TaskList label="Open tasks" tasks={visible} todayKey={todayKey} timeZone={timeZone} breakDays={breakSet} pendingIds={pendingIds} onToggle={toggle} onOpen={(task) => setOpenTaskId(task.id)} onReorder={reorder} reorderLocked={reorderLocked} filterActive={filterActive} />
        </div>
      ) : (
        <p className="text-balance px-4 py-12 text-center text-sm leading-6 text-[var(--muted-foreground)]">
          {doneCount === 0 ? 'Nothing here yet. Type a task above and press Enter.' : 'All done. Type a task above to add another.'}
        </p>
      )}

      <DoneSection tasks={done} count={doneCount} todayKey={todayKey} timeZone={timeZone} onToggle={toggle} onOpen={(task) => setOpenTaskId(task.id)} />

      {openTask && (
        <TaskSheet
          key={openTask.id}
          task={openTask}
          status={getListTaskStatus(ticks.has(openTask.id) ? withDone(openTask, ticks.get(openTask.id)!, todayKey, timeZone) : openTask, todayKey, timeZone)}
          todayKey={todayKey}
          timeZone={timeZone}
          fallbackFocus={titleRef}
          position={sheetPosition}
          onMove={moveOpenTask}
          onClose={() => setOpenTaskId(null)}
          onChanged={(next) => setSaved((current) => current.map((task) => (task.id === next.id ? next : task)))}
          onDeleted={(id) => { setSaved((current) => current.filter((task) => task.id !== id)); setOpenTaskId(null); }}
        />
      )}

      <p role="status" aria-live="polite" data-testid="tasks-status" className="sr-only">{announcement}</p>

      <TaskImportModal key={importKey} isOpen={importOpen} pending={importing} existingNames={saved.map((task) => task.name)} onClose={() => setImportOpen(false)} onImport={runImport} />
    </div>
  );
}
