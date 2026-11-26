'use client';

import { useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createTasks, setTaskCompleted } from '@/actions/tasks';
import { QuickAdd } from '@/components/tasks/QuickAdd';
import { TaskRow } from '@/components/tasks/TaskRow';
import { Card, useToast } from '@/components/ui';
import { getListTaskStatus, splitListTasks, type ListTask } from '@/lib/tasks/list';
import { useAnnouncer } from '@/lib/ui/announcer';
import type { Task } from '@/types/database';

const SHOWN = 5;
const LIST = 'divide-y divide-[color-mix(in_srgb,var(--border)_70%,transparent)]';

const asListTask = (task: Task): ListTask => ({ ...task, items: [], dayTask: null });

/** A row ticked or unticked here: the task as it was when first ticked, and the state the card shows for it. */
interface Mark { snapshot: ListTask; done: boolean }

interface HomeTasksCardProps {
  tasks: ListTask[];
  /** Day tasks already shown in Home's day-task lists: their list tasks are left out here so nothing shows twice. */
  dayTaskIds: readonly string[];
  todayKey: string;
  timeZone: string;
  breakDays?: readonly string[];
  /** The tasks read failed: say so rather than claiming there are no open tasks. */
  loadError?: boolean;
}

/**
 * HomeTasksCard — the top of the Tasks list on Home: an add box and the first open tasks, tickable in place.
 * Adds and ticks are optimistic: a new task shows at the top straight away, and a ticked one stays in its slot,
 * styled done, until Home remounts (tap it again to untick). A failed tick puts the row back with a toast, a
 * failed add gives the text back.
 */
export function HomeTasksCard({ tasks, dayTaskIds, todayKey, timeZone, breakDays, loadError = false }: HomeTasksCardProps) {
  const headingId = useId();
  const router = useRouter();
  const { addToast } = useToast();
  const [announcement, announce] = useAnnouncer();

  const [adding, setAdding] = useState<ListTask[]>([]);
  // Rows ticked in this mount, by id: they keep their slot whatever fresh server data says, until Home remounts.
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(new Map());
  const setMarkDone = (task: ListTask, done: boolean) => setMarks((current) => (
    new Map(current).set(task.id, { snapshot: current.get(task.id)?.snapshot ?? task, done })
  ));
  // Per row with a save on its way: the done state the latest tap asked for.
  const tickWanted = useRef(new Map<string, boolean>());
  // Per marked row: the done state the server last confirmed.
  const serverDone = useRef(new Map<string, boolean>());

  // `saved` follows the server: actions revalidate Home, and a fresh `tasks` prop replaces it.
  const [saved, setSaved] = useState(tasks);
  const [seenTasks, setSeenTasks] = useState(tasks);
  if (tasks !== seenTasks) {
    setSeenTasks(tasks);
    setSaved(tasks);
  }
  const tempSeq = useRef(0);
  // Ids whose origin is known; a refresh can deliver a just-added row before its add answers (see below).
  const [knownIds, setKnownIds] = useState<ReadonlySet<string>>(() => new Set(tasks.map((task) => task.id)));
  const markKnown = (ids: string[]) => setKnownIds((current) => new Set([...current, ...ids]));
  // Rows added in this mount (temporary and confirmed ids): they always show, on top of the cap.
  const [addedIds, setAddedIds] = useState<ReadonlySet<string>>(new Set());
  const markAdded = (ids: string[]) => setAddedIds((current) => new Set([...current, ...ids]));

  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const pendingIds = useMemo(() => new Set(adding.map((task) => task.id)), [adding]);
  const shown = useMemo(() => {
    // A saved row the card did not know stands in for one temporary row of the same name.
    const waiting = new Map<string, number>();
    for (const task of adding) waiting.set(task.name, (waiting.get(task.name) ?? 0) + 1);
    const claimed = new Set<string>();
    const unclaimed = new Map<string, number>();
    for (const task of saved) {
      if (knownIds.has(task.id) || !(waiting.get(task.name) ?? 0)) continue;
      waiting.set(task.name, waiting.get(task.name)! - 1);
      claimed.add(task.id);
      unclaimed.set(task.name, (unclaimed.get(task.name) ?? 0) + 1);
    }
    const shownAdding = adding.filter((task) => {
      const count = unclaimed.get(task.name) ?? 0;
      if (count > 0) unclaimed.set(task.name, count - 1);
      return count === 0;
    });
    const isAdded = (task: ListTask) => addedIds.has(task.id) || claimed.has(task.id);
    const onDayList = new Set(dayTaskIds);
    const { open } = splitListTasks([...shownAdding, ...saved], todayKey, timeZone);
    const unmarked = open.filter((task) => !marks.has(task.id) && !(task.dayTask && onDayList.has(task.dayTask.id)));
    // A marked row uses fresh data while the server still lists it, else its snapshot; sorting by rank keeps its slot.
    const byId = new Map(saved.map((task) => [task.id, task]));
    const marked = [...marks.values()].map(({ snapshot }) => byId.get(snapshot.id) ?? snapshot);
    // Marked and added rows are never cut. Marked rows that were already here take their slots first, so ticking
    // never pulls a new row in or drops one out; added rows sit on top of the cap, so adding never drops one either.
    const slots = SHOWN - marked.filter((task) => !isAdded(task)).length;
    const existing = unmarked.filter((task) => !isAdded(task)).slice(0, Math.max(0, slots));
    return [...unmarked.filter(isAdded), ...existing, ...marked].sort((a, b) => a.rank - b.rank);
  }, [adding, saved, knownIds, addedIds, marks, dayTaskIds, todayKey, timeZone]);

  const add = async (names: string[]): Promise<{ error: Error | null }> => {
    const top = Math.min(0, ...saved.map((task) => task.rank), ...adding.map((task) => task.rank));
    const now = new Date().toISOString();
    const temps = names.map((name, index): ListTask => ({
      id: `adding-${tempSeq.current++}`, user_id: '', name, effort: null, due_date: null, tags: [], priority: 'normal',
      rank: top - names.length + index, is_manually_ranked: false, note: null, completed_at: null, created_at: now, updated_at: now, items: [], dayTask: null,
    }));
    setAdding((current) => [...temps, ...current]);
    markKnown(saved.map((task) => task.id));
    markAdded(temps.map((task) => task.id));

    let created: Task[] | null = null;
    let failure: Error | null = null;
    try {
      const result = await createTasks(names);
      if (result.error || !result.data) failure = new Error(result.error?.message ?? 'Could not add the task.');
      else created = result.data;
    } catch (error) {
      failure = error instanceof Error ? error : new Error('Could not add the task.');
    }

    setAdding((current) => current.filter((task) => !temps.includes(task)));
    if (created) {
      const rows = created;
      setSaved((current) => {
        const known = new Set(current.map((task) => task.id));
        return [...rows.filter((task) => !known.has(task.id)).map(asListTask), ...current];
      });
      markKnown(rows.map((task) => task.id));
      markAdded(rows.map((task) => task.id));
      announce(names.length === 1 ? `Added “${names[0]}”` : `Added ${names.length} tasks`);
    }
    return { error: failure };
  };

  const toggle = async (task: ListTask, done: boolean) => {
    setMarkDone(task, done);
    announce(done ? `Completed: ${task.name}` : `Marked not done: ${task.name}`);
    // Taps on one row go to the server one at a time: a tap made while an earlier one is on its way
    // only updates what the row should end up as, and is sent (if still needed) once that is answered.
    const running = tickWanted.current.has(task.id);
    tickWanted.current.set(task.id, done);
    if (running) return;

    let confirmed = serverDone.current.get(task.id) ?? getListTaskStatus(task, todayKey, timeZone).done;
    let ok = true;
    while (ok && tickWanted.current.get(task.id) !== confirmed) {
      const target = tickWanted.current.get(task.id)!;
      try { ok = !(await setTaskCompleted(task.id, target)).error; } catch { ok = false; }
      if (ok) confirmed = target;
    }
    serverDone.current.set(task.id, confirmed);
    // A failure drops any tap still waiting: the row goes back to what the server has.
    tickWanted.current.delete(task.id);
    if (!ok) {
      setMarkDone(task, confirmed);
      addToast(`Couldn’t update “${task.name}”. Try again.`, 'error');
    }
  };

  return (
    <Card padding="lg">
      <section aria-labelledby={headingId}>
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <h2 id={headingId} className="text-lg font-semibold text-[var(--card-foreground)]">Tasks</h2>
          <Link href="/tasks" className="interaction-target inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
            All tasks
          </Link>
        </div>
        <QuickAdd onAdd={add} placeholder="Add a task…" />
        {shown.length > 0 ? (
          <ul aria-label="Open tasks" className={`mt-2 ${LIST}`}>
            {shown.map((task) => {
              const mark = marks.get(task.id);
              const status = getListTaskStatus(task, todayKey, timeZone);
              return (
                <TaskRow
                  key={task.id}
                  task={task}
                  status={mark ? { ...status, done: mark.done } : status}
                  todayKey={todayKey}
                  breakDays={breakSet}
                  pending={pendingIds.has(task.id)}
                  compact
                  onToggle={(done) => { void toggle(task, done); }}
                  onOpen={() => router.push(`/tasks?task=${encodeURIComponent(task.id)}`)}
                />
              );
            })}
          </ul>
        ) : loadError ? (
          <p className="mt-3 px-1 text-sm text-[var(--muted-foreground)]">Couldn’t load your tasks. Refresh to try again.</p>
        ) : (
          <p className="mt-3 px-1 text-sm text-[var(--muted-foreground)]">No open tasks.</p>
        )}
        <div className="mt-1 px-1">
          <Link href="/tasks/history" className="interaction-target inline-flex min-h-11 items-center rounded-lg text-sm text-[var(--muted-foreground)] underline-offset-4 hover:text-[var(--card-foreground)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
            Task history
          </Link>
        </div>
        <p role="status" aria-live="polite" data-testid="home-tasks-status" className="sr-only">{announcement}</p>
      </section>
    </Card>
  );
}
