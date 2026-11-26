'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { completeDayTaskAtTime, setDayTaskCompleted, updateDayTaskProgress } from '@/actions/day-tasks';
import { recordCompletion } from '@/lib/habits/completions';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { localPartsFromTimestamp } from '@/lib/planner/time';
import { Button } from '@/components/ui';
import { StatusMark } from '@/components/ui/StatusMark';
import { NumberStepper } from '@/components/ui/NumberStepper';
import { FloatingLayer } from '@/components/ui/FloatingLayer';
import type { PlannerBlockTaskStatus, PlannerHabitCompletion } from '@/types/planner';
import type { DayTask, Habit, HabitCompletion } from '@/types/database';

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : 'Couldn’t save. Try again.';
}

/**
 * A local copy of server state that follows fresh props, except while a save is running. When a save settles,
 * the props seen by then count as already seen: they predate the save's own refresh, so they never overwrite it.
 */
function useServerSeededState<T>(serverKey: string, fromServer: () => T) {
  const [local, setLocal] = useState(fromServer);
  const [seenKey, setSeenKey] = useState(serverKey);
  const [saving, setSaving] = useState(false);
  const latestKey = useRef(serverKey);
  useEffect(() => { latestKey.current = serverKey; });
  if (serverKey !== seenKey && !saving) {
    setSeenKey(serverKey);
    setLocal(fromServer());
  }
  const runSave = async (work: () => Promise<void>) => {
    setSaving(true);
    try { await work(); } finally {
      setSeenKey(latestKey.current);
      setSaving(false);
    }
  };
  return { local, setLocal, saving, runSave };
}

/** The StatusMark button: the same element (and mark) whatever the state, so the done sigil draws in when it flips. */
function MarkButton({ label, done, pending, pressed, expanded, anchorRef, onClick, onEscape }: { label: string; done: boolean; pending: boolean; pressed?: boolean; expanded?: boolean; anchorRef?: React.RefObject<HTMLButtonElement | null>; onClick: () => void; onEscape?: () => void }) {
  return <button ref={anchorRef} type="button" disabled={pending} aria-label={label} aria-pressed={pressed} aria-expanded={expanded}
    onClick={(event) => { event.stopPropagation(); onClick(); }}
    onKeyDown={(event) => { if (event.key === 'Escape' && expanded && onEscape) { event.stopPropagation(); onEscape(); } }}
    className="planner-occurrence-log">
    <StatusMark done={done} size={20} />
  </button>;
}

/** A failed one-tap save, shown beside the mark (the mark itself has already gone back). */
function MarkError({ error }: { error: string | null }) {
  return error ? <span role="alert" title={error} className="planner-occurrence-error">{error}</span> : null;
}

/**
 * Popover beside a block's mark. Focus moves to its first field on open; Escape closes it and returns focus to the
 * mark. Its events stay out of the block card (which would open the block editor). Blocks stop pointerdown from
 * bubbling (drag handling), so outside presses are caught in the capture phase: any press outside closes it.
 */
function BlockPopover({ anchorRef, open, label, onClose, children }: { anchorRef: React.RefObject<HTMLButtonElement | null>; open: boolean; label: string; onClose: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>('input') ?? dialog?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (dialogRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, anchorRef]);

  return <FloatingLayer anchorRef={anchorRef} open={open} align="start" className="rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-lg">
    <div ref={dialogRef} role="dialog" aria-label={label} className="p-2"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }}>{children}</div>
  </FloatingLayer>;
}

type HabitLocal = { done: boolean; value: number };

/**
 * Habit block mark, seeded from the loaded completion for the block's date and resynced whenever fresh data
 * arrives. No completion shows as not done. Yes/no habits toggle; count habits and number trackers log through
 * a stepper; every other type shows its status read-only.
 */
export function HabitBlockControl({ habit, dateKey, todayKey, completion, onDone }: { habit: Habit; dateKey: string; todayKey: string; completion: PlannerHabitCompletion | undefined; onDone: () => void }) {
  const serverDone = completion?.done ?? false;
  const serverValue = completion?.value ?? 0;
  const { local, setLocal, saving, runSave } = useServerSeededState<HabitLocal>(`${serverDone}|${serverValue}`, () => ({ done: serverDone, value: serverValue }));
  const [draft, setDraft] = useState(local.value);
  const [error, setError] = useState<string | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  // Future days are read-only for results (mirrors assertResultDateEditable on the server).
  const isFuture = dateKey > todayKey;
  const numericTracker = habit.type === 'tracker' && habit.tracker_mode === 'number';
  const usesStepper = habit.type === 'count' || numericTracker;
  const { done } = local;

  const record = (payload: { completed: boolean; value?: number; trackerValue?: number }) => {
    setError(null);
    void runSave(async () => {
      let failure: string | null = null;
      let saved: HabitCompletion | null = null;
      try {
        const result = await recordCompletion({ habitId: habit.id, dateKey, completed: payload.completed, value: payload.value, trackerValue: payload.trackerValue });
        if (result.error) failure = errorMessage(result.error); else saved = result.data as HabitCompletion | null;
      } catch (caught) {
        failure = errorMessage(caught);
      }
      if (failure) { setError(failure); return; }
      setLocal({ done: saved ? isHabitCompletionComplete(habit, saved) : payload.completed, value: payload.trackerValue ?? payload.value ?? local.value });
      setPopoverOpen(false);
      onDone();
    });
  };

  if (isFuture) return <span className="planner-occurrence-future" title="Future days are read-only">Planned</span>;

  if (usesStepper) {
    const open = () => {
      if (!popoverOpen) { setError(null); setDraft(local.value); }
      setPopoverOpen((current) => !current);
    };
    return <>
      <MarkButton anchorRef={anchorRef} label={`Log ${habit.name}${done ? ', done' : ''}`} done={done} pending={saving} expanded={popoverOpen} onClick={open} onEscape={() => setPopoverOpen(false)} />
      <BlockPopover anchorRef={anchorRef} open={popoverOpen} label={`Log ${habit.name}`} onClose={() => setPopoverOpen(false)}>
        <NumberStepper value={draft} step={habit.increment_step ?? 1} label={`${habit.name}${habit.target_value ? ` / ${habit.target_value}` : ''}${habit.target_unit ? ` ${habit.target_unit}` : ''}`} ariaLabel={`${habit.name} value`} onCommit={setDraft} />
        <div className="mt-2 flex justify-end"><Button type="button" isLoading={saving} onClick={() => record(numericTracker ? { completed: true, trackerValue: draft } : { completed: draft >= (habit.target_value ?? 1), value: draft })}>Log</Button></div>
        {error && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
      </BlockPopover>
    </>;
  }

  // Input, time, timed and choice habits need more than a tick to log (a tap would also wipe their logged
  // details), so the block only shows their status; they are logged from the habit itself.
  if (habit.type !== 'yes_no') {
    return <span role="img" aria-label={`${habit.name} ${done ? 'complete' : 'not complete'}`} className="planner-occurrence-log">
      <StatusMark done={done} size={20} />
    </span>;
  }

  // yes/no habits toggle with a single StatusMark tap.
  return <>
    <MarkButton label={`Mark ${habit.name} ${done ? 'incomplete' : 'complete'}`} done={done} pending={saving} pressed={done} onClick={() => record({ completed: !done })} />
    <MarkError error={error} />
  </>;
}

/** `serverDone` is the loaded `done` while local state still comes from props; null after a local edit. */
type TaskLocal = { completed: boolean; value: number; time: string | null; serverDone: boolean | null };
const taskLocal = (task: PlannerBlockTaskStatus): TaskLocal => ({ completed: task.done, value: task.current_value ?? 0, time: task.completed_time?.slice(0, 5) ?? null, serverDone: task.done });
type TaskResult = { data: DayTask | null; error: unknown };

/**
 * Task block mark: the day task's status as of today, on any block date (future ones included). Every write is
 * for the profile's current day, worked out when it is saved (a page left open past midnight writes the new day).
 * Optimistic; a failed save puts the mark back and says why. The day-task actions revalidate /planner, so fresh
 * data (late badge included) comes back with the action and resyncs the mark.
 */
export function TaskBlockControl({ task, timeZone }: { task: PlannerBlockTaskStatus; timeZone: string }) {
  const { local, setLocal, saving, runSave } = useServerSeededState(`${task.done}|${task.current_value}|${task.completed_time}`, () => taskLocal(task));
  const [error, setError] = useState<string | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [valueDraft, setValueDraft] = useState(local.value);
  const [timeDraft, setTimeDraft] = useState('');
  const anchorRef = useRef<HTMLButtonElement>(null);
  const done = local.serverDone ?? (task.type === 'track' ? local.value >= (task.target_value ?? 1) : task.type === 'time' ? Boolean(local.time) : local.completed);

  const save = (edit: Partial<TaskLocal>, call: (dateKey: string) => Promise<TaskResult>, fromSaved: (saved: DayTask, next: TaskLocal) => TaskLocal) => {
    const previous = local;
    const next = { ...local, ...edit, serverDone: null };
    setLocal(next);
    setError(null);
    void runSave(async () => {
      let failure: string | null = null;
      try {
        const result = await call(dateKeyFromDate(new Date(), timeZone));
        if (result.error) failure = errorMessage(result.error);
        else if (result.data) setLocal(fromSaved(result.data, next));
      } catch (caught) {
        failure = errorMessage(caught);
      }
      if (failure) { setLocal(previous); setError(failure); return; }
      setPopoverOpen(false);
    });
  };

  if (task.type === 'yes_no') {
    return <>
      <MarkButton label={`Mark ${task.name} ${done ? 'incomplete' : 'complete'}`} done={done} pending={saving} pressed={done} onClick={() => {
        const completed = !done;
        save({ completed }, (dateKey) => setDayTaskCompleted(task.id, dateKey, completed), (saved, next) => ({ ...next, completed: Boolean(saved.completed_at) }));
      }} />
      <MarkError error={error} />
    </>;
  }

  const open = () => {
    if (!popoverOpen) {
      setError(null);
      setValueDraft(local.value);
      setTimeDraft(local.time ?? localPartsFromTimestamp(new Date().toISOString(), timeZone).time);
    }
    setPopoverOpen((current) => !current);
  };

  return <>
    <MarkButton anchorRef={anchorRef} label={`Log ${task.name}${done ? ', done' : ''}`} done={done} pending={saving} expanded={popoverOpen} onClick={open} onEscape={() => setPopoverOpen(false)} />
    <BlockPopover anchorRef={anchorRef} open={popoverOpen} label={`Log ${task.name}`} onClose={() => setPopoverOpen(false)}>
      {task.type === 'track' ? <>
        <NumberStepper value={valueDraft} label={`${task.name}${task.target_value ? ` / ${task.target_value}` : ''}${task.target_unit ? ` ${task.target_unit}` : ''}`} ariaLabel={`${task.name} value`} onCommit={setValueDraft} />
        <div className="mt-2 flex justify-end"><Button type="button" isLoading={saving} onClick={() => {
          const value = valueDraft;
          save({ value }, (dateKey) => updateDayTaskProgress(task.id, dateKey, value), (saved, next) => ({ ...next, value: saved.current_value ?? next.value }));
        }}>Log</Button></div>
      </> : <>
        <label className="block text-xs font-medium text-[var(--muted-foreground)]">
          Completed time for {task.name}
          <input type="time" value={timeDraft} onChange={(event) => setTimeDraft(event.target.value)} className="planner-input mt-1 block" />
        </label>
        <div className="mt-2 flex justify-end"><Button type="button" isLoading={saving} disabled={!timeDraft} onClick={() => {
          const time = timeDraft;
          save({ time }, (dateKey) => completeDayTaskAtTime(task.id, dateKey, time), (saved, next) => ({ ...next, time: saved.completed_time?.slice(0, 5) ?? next.time }));
        }}>Save</Button></div>
      </>}
      {error && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
    </BlockPopover>
  </>;
}
