'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { completeDayTaskAtTime, createDayTask, deleteDayTask, setDayTaskCompleted, updateDayTask, updateDayTaskNote, updateDayTaskProgress, type UpdateDayTaskInput } from '@/actions/day-tasks';
import { Button, ConfirmModal, LateBadge, Modal, ModalFooter } from '@/components/ui';
import { breakAwareDaysLate } from '@/lib/breaks';
import { EntryCardHeader, NoteToggle } from '@/components/entry-notes/EntryCardHeader';
import { EntryNoteEditor } from '@/components/entry-notes/EntryNoteEditor';
import { StatusMark } from '@/components/ui/StatusMark';
import { NumberStepper } from '@/components/ui/NumberStepper';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { TASK_NAME_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { DateChips } from '@/components/ui/DateChips';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { isDayTaskComplete } from '@/lib/daily-progress';
import { focusedRow, moveFocusOffRow } from '@/lib/ui/focus';
import type { DayTask, DayTaskType } from '@/types/database';

/** Viewed date key for carryover lists (when set, tasks show a LateBadge) and the break days lateness skips. */
const LateAsOfContext = createContext<{ asOf?: string; breakDays?: ReadonlySet<string> }>({});

const SAVE_FAILED = 'Could not save. Check your connection and try again.';
const DELETE_FAILED = 'Could not delete. Check your connection and try again.';

/** Runs one card action at a time; a failed or rejected one leaves a message and frees the controls. */
function useTaskAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const run = <T extends { error: unknown }>(action: () => Promise<T>, done: (result: T) => void, failure = SAVE_FAILED) => {
    setError('');
    startTransition(async () => {
      const result = await action().catch(() => null);
      if (!result || result.error) setError(failure); else done(result);
    });
  };
  return { pending, error, run };
}

type TaskProps = { task: DayTask; date: string; onChange: (task: DayTask) => void; onDelete: () => void; onEdit: () => void; compact?: boolean };

export function DayTaskList({ initialTasks, date, todayKey, onTasksChange, heading = 'Day tasks', showAdd = true, readOnly = false, showAssignment = false, lateAsOf, breakDays }: { initialTasks: DayTask[]; date: string; todayKey?: string; onTasksChange?: (tasks: DayTask[]) => void; heading?: string; showAdd?: boolean; readOnly?: boolean; showAssignment?: boolean; lateAsOf?: string; /** Break day keys: they never count toward Late badges. */ breakDays?: readonly string[] }) {
  const headingId = useId();
  const [tasks, setTasks] = useState(initialTasks);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<DayTask | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeDate, setNoticeDate] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState('');
  const tasksRef = useRef(initialTasks);
  // A new `initialTasks` (fresh server props, or the parent echoing a publish) replaces the list.
  const [seenInitial, setSeenInitial] = useState(initialTasks);
  if (initialTasks !== seenInitial) { setSeenInitial(initialTasks); setTasks(initialTasks); }
  useEffect(() => { tasksRef.current = seenInitial; }, [seenInitial]);
  const completed = tasks.filter(isDayTaskComplete).length;
  const planningOnly = Boolean(todayKey && date > todayKey);
  const publishTasks = (next: DayTask[]) => { tasksRef.current = next; setTasks(next); onTasksChange?.(next); };
  const replaceTask = (task: DayTask) => publishTasks(tasksRef.current.map((item) => item.id === task.id ? task : item));
  // Focus lands on the heading when the last task goes.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const removeTask = (id: string) => {
    // A deleted task's card leaves the page: keep keyboard focus on a neighbouring task.
    moveFocusOffRow(focusedRow(id), () => headingRef.current);
    publishTasks(tasksRef.current.filter((item) => item.id !== id));
  };

  const lateContext = useMemo(() => ({ asOf: lateAsOf, breakDays: breakDays ? new Set(breakDays) : undefined }), [lateAsOf, breakDays]);

  // The status notice auto-hides after 3 seconds.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => { setNotice(''); setNoticeDate(null); }, 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (readOnly) return <section aria-label={heading}>
    <div className="mb-4"><h2 className="text-lg font-semibold">{heading}</h2></div>
    <div className="space-y-3">{tasks.map((task) => <article key={task.id} className="rounded-2xl border border-[var(--border)] bg-[var(--secondary)]/45 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{task.name}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">Originally assigned {task.task_date} · {describeAge(task.task_date, date)}</p></div><span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold">Read-only</span></div></article>)}</div>
  </section>;

  return <LateAsOfContext.Provider value={lateContext}><section aria-labelledby={headingId}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-lg font-semibold text-[var(--card-foreground)] focus-visible:outline-none">{heading}</h2><div className="flex flex-wrap items-center gap-2">{tasks.length > 0 && <span className="text-sm text-[var(--muted-foreground)]">{completed}/{tasks.length} done</span>}{showAdd && <Button size="sm" onClick={() => { setFormError(''); setAdding(true); }}>Add task</Button>}</div></div>
    {planningOnly && <p className="mb-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]">Future dates are for planning. You can add or edit tasks now and record results when the day arrives.</p>}
    {tasks.length === 0 ? showAdd ? <button onClick={() => { setFormError(''); setAdding(true); }} className="min-h-24 w-full rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/45 px-5 text-center text-sm text-[var(--muted-foreground)] transition-colors hover:border-[var(--ring)] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Nothing extra planned for this day. Add a one-off yes/no, time, or tracking task.</button> : null : <div className="space-y-3">{tasks.map((task) => <div key={`${task.id}:${date}`} data-row-id={task.id}>{showAssignment && <p className="mb-1.5 px-1 text-xs text-[var(--muted-foreground)]">Originally assigned {task.task_date} · {describeAge(task.task_date, date)}</p>}{planningOnly ? <PlanningTask task={task} date={date} onChange={replaceTask} onDelete={() => removeTask(task.id)} onEdit={() => { setFormError(''); setEditing(task); }} /> : task.type === 'time' ? <TimeTask task={task} date={date} onChange={replaceTask} onDelete={() => removeTask(task.id)} onEdit={() => { setFormError(''); setEditing(task); }} /> : task.type === 'yes_no' ? <YesNoTask task={task} date={date} onChange={replaceTask} onDelete={() => removeTask(task.id)} onEdit={() => { setFormError(''); setEditing(task); }} /> : <TrackTask task={task} date={date} onChange={replaceTask} onDelete={() => removeTask(task.id)} onEdit={() => { setFormError(''); setEditing(task); }} />}</div>)}</div>}
    {notice && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{notice}{noticeDate && <> · <Link href={`/?date=${noticeDate}`} className="font-semibold text-[var(--primary)] underline underline-offset-2">View</Link></>}</p>}
    {showAdd && <DayTaskForm key={date} open={adding} date={date} todayKey={todayKey ?? date} pending={pending} error={formError} onClose={() => setAdding(false)} onCreate={(input) => startTransition(async () => { setFormError(''); const result = await createDayTask(input).catch(() => null); if (!result?.data) { setFormError(SAVE_FAILED); return; } const created = result.data as DayTask; if (created.task_date === date) publishTasks([...tasksRef.current, created]); else { setNotice(`Added to ${formatCalendarDateKey(created.task_date, { weekday: 'short', day: 'numeric', month: 'short' })}`); setNoticeDate(created.task_date); } setAdding(false); })} />}
    {editing && <DayTaskEditForm task={editing} todayKey={todayKey ?? date} pending={pending} error={formError} onClose={() => setEditing(null)} onSave={(input) => startTransition(async () => { setFormError(''); const result = await updateDayTask(editing.id, input).catch(() => null); if (!result?.data) { setFormError(SAVE_FAILED); return; } const row = result.data as DayTask; const updated = { ...editing, name: row.name, task_date: row.task_date, target_value: row.target_value, target_unit: row.target_unit, updated_at: row.updated_at }; if (updated.task_date === date) replaceTask(updated); else removeTask(updated.id); if (result.error) { setNotice(result.error.message); setNoticeDate(null); } else if (updated.task_date === date) { setNotice('Task updated.'); setNoticeDate(null); } else { setNotice(`Moved to ${formatCalendarDateKey(updated.task_date, { weekday: 'short', day: 'numeric', month: 'short' })}`); setNoticeDate(updated.task_date); } setEditing(null); })} />}
  </section></LateAsOfContext.Provider>;
}

function ActionError({ message }: { message: string }) {
  return message ? <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{message}</p> : null;
}

function describeAge(assignmentDate: string, selectedDate: string): string {
  const days = Math.max(0, Math.round((Date.parse(`${selectedDate}T00:00:00Z`) - Date.parse(`${assignmentDate}T00:00:00Z`)) / 86_400_000));
  return days === 0 ? 'assigned today' : `${days} day${days === 1 ? '' : 's'} old`;
}

function DayTaskForm({ open, date, todayKey, pending, error, onClose, onCreate }: { open: boolean; date: string; todayKey: string; pending: boolean; error: string; onClose: () => void; onCreate: (input: { name: string; taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) => void }) {
  const [name, setName] = useState(''); const [taskDate, setTaskDate] = useState(date); const [type, setType] = useState<DayTaskType>('track'); const [target, setTarget] = useState(1); const [unit, setUnit] = useState('times');
  return <Modal isOpen={open} onClose={onClose} title="Add a day task"><form onSubmit={(event) => { event.preventDefault(); onCreate({ name, taskDate, type, ...(type === 'track' ? { targetValue: target, targetUnit: unit } : {}) }); }}><div className="space-y-4"><label className="block text-sm font-medium">Task name<AutoTextarea autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={TASK_NAME_MAX} submitOnEnter className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><div><label className="block text-sm font-medium">Date<input type="date" value={taskDate} onChange={(event) => setTaskDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><div className="mt-2"><DateChips todayKey={todayKey} value={taskDate} onSelect={setTaskDate} /></div></div><fieldset><legend className="mb-2 text-sm font-medium">Task type</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{(['yes_no', 'track', 'time'] as DayTaskType[]).map((value) => <button key={value} type="button" onClick={() => setType(value)} aria-pressed={type === value} className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${type === value ? 'border-[color:color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'border-[var(--border)] hover:bg-[var(--secondary)]'}`}>{value === 'yes_no' ? 'Yes / No' : value === 'time' ? 'Time entry' : 'Track progress'}</button>)}</div></fieldset>{type === 'time' ? <p className="rounded-xl bg-[var(--secondary)] px-3 py-3 text-sm leading-5 text-[var(--muted-foreground)]">Use this for a clock time, such as recording when you woke up. You’ll enter the time once the task is done.</p> : type === 'yes_no' ? <p className="rounded-xl bg-[var(--secondary)] px-3 py-3 text-sm leading-5 text-[var(--muted-foreground)]">Use this for a simple one-time completion you can check off.</p> : <div className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,0.8fr)] gap-3"><label className="block text-sm font-medium">Target<input type="number" min="0.01" step="0.01" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><label className="block text-sm font-medium">Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={TRACKER_LABEL_MAX} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label></div>}</div><ActionError message={error} /><ModalFooter><Button type="button" variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button><Button type="submit" isLoading={pending} disabled={!name.trim() || !taskDate || (type === 'track' && target <= 0)}>Add task</Button></ModalFooter></form></Modal>;
}

function TrackTask({ task, date, onChange, onDelete, onEdit }: TaskProps) {
  const initialValue = task.current_value ?? 0;
  const [optimisticValue, setOptimisticValue] = useState(initialValue);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const deletion = useTaskAction();
  const confirmed = useRef(initialValue);
  const desired = useRef(initialValue);
  const failed = useRef<number | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (saving.current) return;
    const next = task.current_value ?? 0;
    confirmed.current = next;
    desired.current = next;
    setOptimisticValue(next);
  }, [task.current_value]);

  const flush = async () => {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    while (desired.current !== confirmed.current) {
      const valueToSave = desired.current;
      const result = await updateDayTaskProgress(task.id, date, valueToSave).catch(() => null);
      if (!result || result.error || !result.data) {
        failed.current = valueToSave;
        desired.current = confirmed.current;
        setOptimisticValue(confirmed.current);
        setSaveError(true);
        break;
      }
      confirmed.current = valueToSave;
      failed.current = null;
      onChange(result.data as DayTask);
    }
    saving.current = false;
    setPending(false);
  };

  const update = (value: number) => {
    const next = Math.max(0, value);
    desired.current = next;
    setOptimisticValue(next);
    setSaveError(false);
    void flush();
  };
  const target = task.target_value ?? 1;

  return <TaskShell task={{ ...task, current_value: optimisticValue }} date={date} pending={pending || deletion.pending} error={deletion.error} onChange={onChange} onEdit={onEdit} onDelete={() => deletion.run(() => deleteDayTask(task.id), onDelete, DELETE_FAILED)}>
    <div className="flex flex-col items-start gap-2">
      <NumberStepper value={optimisticValue} ariaLabel={`${task.name} progress`} clearOnEnter label={`${optimisticValue} / ${target}${task.target_unit ? ` ${task.target_unit}` : ''}`} onCommit={update} />
      {pending && <span className="sr-only" role="status">Saving task progress</span>}
      {saveError && <span role="alert" className="text-xs text-[var(--danger)]">Could not save. <button type="button" className="min-h-11 font-semibold underline" onClick={() => failed.current !== null && update(failed.current)}>Retry</button></span>}
    </div>
  </TaskShell>;
}

function TimeTask({ task, date, onChange, onDelete, onEdit }: TaskProps) { const [time, setTime] = useState(task.completed_time?.slice(0, 5) ?? ''); const { pending, error, run } = useTaskAction(); const save = () => run(() => completeDayTaskAtTime(task.id, date, time), (result) => { if (result.data) onChange(result.data as DayTask); }); return <TaskShell task={task} date={date} pending={pending} error={error} onChange={onChange} onEdit={onEdit} onDelete={() => run(() => deleteDayTask(task.id), onDelete, DELETE_FAILED)}><div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><label className="sr-only" htmlFor={`day-task-time-${task.id}`}>Completed time for {task.name}</label><input id={`day-task-time-${task.id}`} type="time" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-11 min-w-0 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><Button size="sm" onClick={save} isLoading={pending} disabled={!time} className="whitespace-nowrap">Save time</Button></div></TaskShell>; }

function YesNoTask({ task, date, onChange, onDelete, onEdit, compact }: TaskProps) { const { pending, error, run } = useTaskAction(); const completed = Boolean(task.completed_at); const toggle = () => run(() => setDayTaskCompleted(task.id, date, !completed), (result) => { if (result.data) onChange(result.data as DayTask); }); return <TaskShell task={task} date={date} pending={pending} error={error} inlineControl={compact} onChange={onChange} onEdit={onEdit} onToggle={toggle} toggleLabel={completed ? `Mark ${task.name} incomplete` : `Mark ${task.name} complete`} onDelete={() => run(() => deleteDayTask(task.id), onDelete, DELETE_FAILED)}>{null}</TaskShell>; }

function TaskShell({ task, date, pending, error = '', onChange, onEdit, onDelete, children, inlineControl = false, onToggle, toggleLabel }: { task: DayTask; date?: string; pending: boolean; error?: string; onChange?: (task: DayTask) => void; onEdit: () => void; onDelete: () => void; children: React.ReactNode; inlineControl?: boolean; onToggle?: () => void; toggleLabel?: string }) {
  const complete = isDayTaskComplete(task);
  const [noteOpen, setNoteOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const linked = Boolean(task.source_task_id);
  const meta = task.type === 'time'
    ? (complete ? `Recorded at ${task.completed_time?.slice(0, 5)}` : 'Record a clock time')
    : task.type === 'yes_no'
      ? (complete ? 'Completed' : 'Simple completion check')
      : `Track progress${complete ? ' · completed' : ''}`;
  const noteToggle = date && onChange ? <NoteToggle hasNote={Boolean(task.note)} open={noteOpen} onToggle={() => setNoteOpen((value) => !value)} /> : undefined;
  const trailing = <div className="flex items-start gap-2">{inlineControl && !onToggle && <div className="min-w-0">{children}</div>}<ActionMenu label={`Actions for ${task.name}`} disabled={pending} items={[{ label: 'Edit', onSelect: onEdit }, { label: 'Delete', destructive: true, onSelect: linked ? () => setConfirmingDelete(true) : onDelete }]} /></div>;
  const late = useContext(LateAsOfContext);
  const lateDays = late.asOf ? breakAwareDaysLate(task.task_date, late.asOf, late.breakDays) : 0;
  // Kept out of the click-to-complete button (onToggle) so the link is never nested inside a button.
  const fromTasksLink = <Link href="/tasks" aria-label={`From Tasks: ${task.name}`} className="interaction-target mt-0.5 inline-flex min-h-11 items-center text-xs text-[var(--muted-foreground)] underline underline-offset-2 hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">From Tasks</Link>;
  const titleBlock = <span className="min-w-0"><span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className={`min-w-0 [overflow-wrap:anywhere] ${complete ? 'text-[var(--success)]' : 'text-[var(--card-foreground)]'}`}>{task.name}</span><LateBadge days={lateDays} className="shrink-0" /></span><span className="mt-0.5 block [overflow-wrap:anywhere] text-xs font-normal text-[var(--muted-foreground)]">{meta}</span>{linked && !onToggle && fromTasksLink}</span>;
  const deleteConfirm = linked ? <ConfirmModal open={confirmingDelete} title="Delete this day task?" pending={pending} onConfirm={() => { setConfirmingDelete(false); onDelete(); }} onClose={() => setConfirmingDelete(false)}>This removes it from this day. It stays in your Tasks list{complete ? ' as done' : ''}.</ConfirmModal> : null;
  const noteEditor = date && onChange ? <EntryNoteEditor label={task.name} initialNote={task.note} open={noteOpen} onSave={async (note) => { const result = await updateDayTaskNote(task.id, date, note).catch(() => null); if (!result?.data || result.error) throw result?.error ?? new Error('Could not save note.'); onChange(result.data as DayTask); return (result.data as DayTask).note ?? null; }} /> : null;

  // Click-the-card completion (yes/no only): the clickable surface wraps status + title and sits as
  // a sibling of the note toggle and trailing actions, so those stay interactive and the markup is
  // valid (no nested buttons). Mirrors YesNoHabit.
  if (onToggle) {
    return <article aria-busy={pending || undefined} className={`@container/task rounded-2xl border p-4 transition-colors ${complete ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)] bg-[var(--card)]'}`}>
      <div className="grid grid-cols-1 @min-[12rem]/task:grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <button type="button" onClick={onToggle} disabled={pending} aria-pressed={complete} aria-label={toggleLabel} className="interaction-target -m-1 flex min-w-0 items-start gap-2 rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-60">
          <span className="flex items-start pt-0.5"><StatusMark done={complete} size={22} /></span>
          {titleBlock}
        </button>
        <div className="flex flex-wrap items-start gap-1">{noteToggle}{trailing}</div>
      </div>
      {linked && <div className="pl-[30px]">{fromTasksLink}</div>}
      {noteEditor}
      <ActionError message={error} />
      {deleteConfirm}
    </article>;
  }

  return <article aria-busy={pending || undefined} className={`@container/task rounded-2xl border p-4 transition-colors ${complete ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)] bg-[var(--card)]'}`}>
    <EntryCardHeader
      status={<StatusMark done={complete} size={22} />}
      title={titleBlock}
      note={noteToggle}
      trailing={trailing}
    />
    {!inlineControl && <div className="mt-3 min-w-0">{children}</div>}
    {noteEditor}
    <ActionError message={error} />
    {deleteConfirm}
  </article>;
}

function PlanningTask(props: TaskProps) { const { pending, error, run } = useTaskAction(); return <TaskShell task={props.task} pending={pending} error={error} onEdit={props.onEdit} onDelete={() => run(() => deleteDayTask(props.task.id), props.onDelete, DELETE_FAILED)}><span className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--muted-foreground)]">Planned</span></TaskShell>; }

function DayTaskEditForm({ task, todayKey, pending, error, onClose, onSave }: { task: DayTask; todayKey: string; pending: boolean; error: string; onClose: () => void; onSave: (input: UpdateDayTaskInput) => void }) {
  const [name, setName] = useState(task.name); const [taskDate, setTaskDate] = useState(task.task_date); const [target, setTarget] = useState(task.target_value ?? 1); const [unit, setUnit] = useState(task.target_unit ?? 'times');
  return <Modal isOpen onClose={onClose} title="Edit day task"><form onSubmit={(event) => { event.preventDefault(); onSave({ name, taskDate, ...(task.type === 'track' ? { targetValue: target, targetUnit: unit } : {}) }); }}><div className="space-y-4"><label className="block text-sm font-medium">Task name<AutoTextarea autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={TASK_NAME_MAX} submitOnEnter className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5" /></label><div><label className="block text-sm font-medium">Assignment date<input type="date" value={taskDate} onChange={(event) => setTaskDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><div className="mt-2"><DateChips todayKey={todayKey} value={taskDate} onSelect={setTaskDate} /></div></div><div className="rounded-xl bg-[var(--secondary)] p-3 text-sm"><span className="font-medium">Task type:</span> {task.type === 'yes_no' ? 'Yes / No' : task.type === 'time' ? 'Time entry' : 'Track progress'} <span className="text-[var(--muted-foreground)]">(cannot be changed)</span></div>{task.type === 'track' && <div className="grid grid-cols-2 gap-3"><label className="text-sm font-medium">Target<input type="number" min="0.01" step="0.01" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="text-sm font-medium">Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={TRACKER_LABEL_MAX} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label></div>}</div><ActionError message={error} /><ModalFooter><Button type="button" variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button><Button type="submit" isLoading={pending} disabled={!name.trim() || !taskDate || (task.type === 'track' && target <= 0)}>Save task</Button></ModalFooter></form></Modal>;
}
