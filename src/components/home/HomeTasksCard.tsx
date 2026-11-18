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
import { focusedRow, moveFocusOffRow } from '@/lib/ui/focus';
import type { Task } from '@/types/database';

const SHOWN = 5;
const LIST = 'divide-y divide-[color-mix(in_srgb,var(--border)_70%,transparent)]';

const asListTask = (task: Task): ListTask => ({ ...task, items: [], dayTask: null });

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
 * Adds and ticks are optimistic (same approach as TasksView): a new task shows at the top straight away and
 * a ticked one leaves at once; a failed tick puts the row back with a toast, a failed add gives the text back.
 */
export function HomeTasksCard({ tasks, dayTaskIds, todayKey, timeZone, breakDays, loadError = false }: HomeTasksCardProps) {
  const headingId = useId();
  const router = useRouter();
  const { addToast } = useToast();
  // Focus lands here when the last row is ticked away.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announcement, announce] = useAnnouncer();

  const [adding, setAdding] = useState<ListTask[]>([]);
  // Ids ticked here: hidden at once, and kept hidden (the server now has them done) unless the tick failed.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  // Ticked ids the server has confirmed done: forgotten once a refresh no longer lists them as open.
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());

  // `saved` follows the server: actions revalidate Home, and a fresh `tasks` prop replaces it.
  const [saved, setSaved] = useState(tasks);
  const [seenTasks, setSeenTasks] = useState(tasks);
  if (tasks !== seenTasks) {
    setSeenTasks(tasks);
    setSaved(tasks);
    if (confirmed.size) {
      // A confirmed tick the fresh list still shows open came from a stale read: keep hiding it. In-flight ticks
      // are never confirmed yet, so they stay hidden until the server answers.
      const stillOpen = new Set(splitListTasks(tasks, todayKey, timeZone).open.map((task) => task.id));
      const drop = [...confirmed].filter((id) => !stillOpen.has(id));
      if (drop.length) {
        setTicked((current) => new Set([...current].filter((id) => !drop.includes(id))));
        setConfirmed(new Set([...confirmed].filter((id) => !drop.includes(id))));
      }
    }
  }
  const tempSeq = useRef(0);
  // Ids whose origin is known; a refresh can deliver a just-added row before its add answers (see below).
  const [knownIds, setKnownIds] = useState<ReadonlySet<string>>(() => new Set(tasks.map((task) => task.id)));
  const markKnown = (ids: string[]) => setKnownIds((current) => new Set([...current, ...ids]));

  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const pendingIds = useMemo(() => new Set(adding.map((task) => task.id)), [adding]);
  const shown = useMemo(() => {
    // A saved row the card did not know stands in for one temporary row of the same name.
    const unclaimed = new Map<string, number>();
    if (adding.length) for (const task of saved) if (!knownIds.has(task.id)) unclaimed.set(task.name, (unclaimed.get(task.name) ?? 0) + 1);
    const shownAdding = adding.filter((task) => {
      const count = unclaimed.get(task.name) ?? 0;
      if (count > 0) unclaimed.set(task.name, count - 1);
      return count === 0;
    });
    const onDayList = new Set(dayTaskIds);
    const { open } = splitListTasks([...shownAdding, ...saved], todayKey, timeZone);
    return open
      .filter((task) => !ticked.has(task.id) && !(task.dayTask && onDayList.has(task.dayTask.id)))
      .slice(0, SHOWN);
  }, [adding, saved, knownIds, ticked, dayTaskIds, todayKey, timeZone]);

  const add = async (names: string[]): Promise<{ error: Error | null }> => {
    const top = Math.min(0, ...saved.map((task) => task.rank), ...adding.map((task) => task.rank));
    const now = new Date().toISOString();
    const temps = names.map((name, index): ListTask => ({
      id: `adding-${tempSeq.current++}`, user_id: '', name, effort: null, due_date: null, tags: [], priority: 'normal',
      rank: top - names.length + index, is_manually_ranked: false, note: null, completed_at: null, created_at: now, updated_at: now, items: [], dayTask: null,
    }));
    setAdding((current) => [...temps, ...current]);
    markKnown(saved.map((task) => task.id));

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
      announce(names.length === 1 ? `Added “${names[0]}”` : `Added ${names.length} tasks`);
    }
    return { error: failure };
  };

  const tick = async (task: ListTask) => {
    if (ticked.has(task.id)) return;
    // The row leaves at once: keep keyboard focus in the list.
    moveFocusOffRow(focusedRow(task.id), () => headingRef.current);
    announce(`Moved to Done: ${task.name}`);
    setTicked((current) => new Set(current).add(task.id));
    let ok: boolean;
    try { ok = !(await setTaskCompleted(task.id, true)).error; } catch { ok = false; }
    if (ok) { setConfirmed((current) => new Set(current).add(task.id)); return; }
    setTicked((current) => { const next = new Set(current); next.delete(task.id); return next; });
    addToast(`Couldn’t update “${task.name}”. Try again.`, 'error');
  };

  return (
    <Card padding="lg">
      <section aria-labelledby={headingId}>
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-lg font-semibold text-[var(--card-foreground)] focus-visible:outline-none">Tasks</h2>
          <Link href="/tasks" className="interaction-target inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
            All tasks
          </Link>
        </div>
        <QuickAdd onAdd={add} placeholder="Add a task…" />
        {shown.length > 0 ? (
          <ul aria-label="Open tasks" className={`mt-2 ${LIST}`}>
            {shown.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                status={getListTaskStatus(task, todayKey, timeZone)}
                todayKey={todayKey}
                breakDays={breakSet}
                pending={pendingIds.has(task.id)}
                compact
                onToggle={(done) => { if (done) void tick(task); }}
                onOpen={() => router.push(`/tasks?task=${encodeURIComponent(task.id)}`)}
              />
            ))}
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
