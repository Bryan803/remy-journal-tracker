'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { completeDayTaskAtTime, createDayTask, deleteDayTask, setDayTaskCompleted, updateDayTaskProgress } from '@/actions/day-tasks';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { DayTask, DayTaskType } from '@/types/database';

type TaskProps = { task: DayTask; onChange: (task: DayTask) => void; onDelete: () => void };

export function DayTaskList({ initialTasks, date, onTasksChange, heading = 'Day tasks', eyebrow = 'One day only', showAdd = true, readOnly = false, showAssignment = false }: { initialTasks: DayTask[]; date: string; onTasksChange?: (tasks: DayTask[]) => void; heading?: string; eyebrow?: string; showAdd?: boolean; readOnly?: boolean; showAssignment?: boolean }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const [pending, startTransition] = useTransition();
  const completed = tasks.filter((task) => Boolean(task.completed_at)).length;
  const replaceTask = (task: DayTask) => setTasks((items) => { const next = items.map((item) => item.id === task.id ? task : item); onTasksChange?.(next); return next; });
  const removeTask = (id: string) => setTasks((items) => { const next = items.filter((item) => item.id !== id); onTasksChange?.(next); return next; });

  if (readOnly) return <section aria-label={heading}>
    <div className="mb-4"><p className="text-sm font-medium text-[#806d49] dark:text-[#d9c48b]">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold">{heading}</h2></div>
    <div className="space-y-3">{tasks.map((task) => <article key={task.id} className="rounded-2xl border border-[var(--border)] bg-[var(--secondary)]/45 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{task.name}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">Originally assigned {task.task_date} · {describeAge(task.task_date, date)}</p></div><span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold">Read-only</span></div></article>)}</div>
  </section>;

  return <section aria-labelledby="day-tasks-heading">
    <div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-sm font-medium text-[#6c8777]">{eyebrow}</p><h2 id="day-tasks-heading" className="mt-1 text-lg font-semibold text-[var(--card-foreground)]">{heading}</h2></div><div className="flex items-center gap-2">{tasks.length > 0 && <span className="text-sm text-[var(--muted-foreground)]">{completed}/{tasks.length} done</span>}{showAdd && <Button size="sm" onClick={() => setAdding(true)}>Add task</Button>}</div></div>
    {tasks.length === 0 ? showAdd ? <button onClick={() => setAdding(true)} className="min-h-24 w-full rounded-2xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/45 px-5 text-center text-sm text-[var(--muted-foreground)] transition-colors hover:border-[#9fbaa7] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Nothing extra planned for this day. Add a one-off yes/no, time, or tracking task.</button> : null : <div className="space-y-3">{tasks.map((task) => <div key={`${task.id}:${date}`}>{showAssignment && <p className="mb-1.5 px-1 text-xs text-[var(--muted-foreground)]">Originally assigned {task.task_date} · {describeAge(task.task_date, date)}</p>}{task.type === 'time' ? <TimeTask task={task} onChange={replaceTask} onDelete={() => removeTask(task.id)} /> : task.type === 'yes_no' ? <YesNoTask task={task} onChange={replaceTask} onDelete={() => removeTask(task.id)} /> : <TrackTask task={task} onChange={replaceTask} onDelete={() => removeTask(task.id)} />}</div>)}</div>}
    {notice && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{notice}</p>}
    {showAdd && <DayTaskForm key={date} open={adding} date={date} pending={pending} onClose={() => setAdding(false)} onCreate={(input) => startTransition(async () => { const result = await createDayTask(input); if (!result.data) return; const created = result.data as DayTask; if (created.task_date === date) setTasks((items) => { const next = [...items, created]; onTasksChange?.(next); return next; }); else setNotice(`Task scheduled for ${created.task_date}.`); setAdding(false); })} />}
  </section>;
}

function describeAge(assignmentDate: string, selectedDate: string): string {
  const days = Math.max(0, Math.round((Date.parse(`${selectedDate}T00:00:00Z`) - Date.parse(`${assignmentDate}T00:00:00Z`)) / 86_400_000));
  return days === 0 ? 'assigned today' : `${days} day${days === 1 ? '' : 's'} old`;
}

function DayTaskForm({ open, date, pending, onClose, onCreate }: { open: boolean; date: string; pending: boolean; onClose: () => void; onCreate: (input: { name: string; taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) => void }) {
  const [name, setName] = useState(''); const [taskDate, setTaskDate] = useState(date); const [type, setType] = useState<DayTaskType>('track'); const [target, setTarget] = useState(1); const [unit, setUnit] = useState('times');
  return <Modal isOpen={open} onClose={onClose} title="Add a day task"><div className="space-y-4"><label className="block text-sm font-medium">Task name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><label className="block text-sm font-medium">Date<input type="date" value={taskDate} onChange={(event) => setTaskDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><fieldset><legend className="mb-2 text-sm font-medium">Task type</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{(['yes_no', 'track', 'time'] as DayTaskType[]).map((value) => <button key={value} type="button" onClick={() => setType(value)} aria-pressed={type === value} className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${type === value ? 'border-[#6c9a7d] bg-[#e5f0e8] text-[#356859] dark:bg-[#2e4738] dark:text-[#c7e4d1]' : 'border-[var(--border)] hover:bg-[var(--secondary)]'}`}>{value === 'yes_no' ? 'Yes / No' : value === 'time' ? 'Time entry' : 'Track progress'}</button>)}</div></fieldset>{type === 'time' ? <p className="rounded-xl bg-[var(--secondary)] px-3 py-3 text-sm leading-5 text-[var(--muted-foreground)]">Use this for a clock time, such as recording when you woke up. You’ll enter the time once the task is done.</p> : type === 'yes_no' ? <p className="rounded-xl bg-[var(--secondary)] px-3 py-3 text-sm leading-5 text-[var(--muted-foreground)]">Use this for a simple one-time completion you can check off.</p> : <div className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,0.8fr)] gap-3"><label className="block text-sm font-medium">Target<input type="number" min="1" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><label className="block text-sm font-medium">Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label></div>}</div><ModalFooter><Button variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button><Button isLoading={pending} disabled={!name.trim() || !taskDate || (type === 'track' && target <= 0)} onClick={() => onCreate({ name, taskDate, type, ...(type === 'track' ? { targetValue: target, targetUnit: unit } : {}) })}>Add task</Button></ModalFooter></Modal>;
}

function TrackTask({ task, onChange, onDelete }: TaskProps) {
  const initialValue = task.current_value ?? 0;
  const [optimisticValue, setOptimisticValue] = useState(initialValue);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [deletePending, startDelete] = useTransition();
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
      const result = await updateDayTaskProgress(task.id, valueToSave);
      if (result.error || !result.data) {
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

  return <TaskShell task={{ ...task, current_value: optimisticValue }} pending={pending || deletePending} onDelete={() => startDelete(async () => { const result = await deleteDayTask(task.id); if (!result.error) onDelete(); })}>
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" aria-label="Decrease task progress" disabled={optimisticValue <= 0} onClick={() => update(desired.current - 1)} className="interaction-target inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] disabled:opacity-40"><ProgressMinusIcon /></button>
      <span className="min-w-20 text-center font-semibold tabular-nums">{optimisticValue} / {target} {task.target_unit}</span>
      <button type="button" aria-label="Increase task progress" onClick={() => update(desired.current + 1)} className="interaction-target inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e3eee5] text-[#477760] dark:bg-[#314a3a] dark:text-[#b8d8c1]"><ProgressPlusIcon /></button>
      {pending && <span className="sr-only" role="status">Saving task progress</span>}
      {saveError && <span role="alert" className="basis-full text-right text-xs text-[#a33f3f] dark:text-[#f0aaaa]">Could not save. <button type="button" className="min-h-11 font-semibold underline" onClick={() => failed.current !== null && update(failed.current)}>Retry</button></span>}
    </div>
  </TaskShell>;
}

function ProgressMinusIcon() { return <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 20 20" fill="none"><path d="M5 10h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>; }
function ProgressPlusIcon() { return <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 20 20" fill="none"><path d="M10 5v10M5 10h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>; }

function TimeTask({ task, onChange, onDelete }: TaskProps) { const [time, setTime] = useState(task.completed_time?.slice(0, 5) ?? ''); const [pending, startTransition] = useTransition(); const save = () => startTransition(async () => { const result = await completeDayTaskAtTime(task.id, time); if (result.data) onChange(result.data as DayTask); }); return <TaskShell task={task} pending={pending} onDelete={() => startTransition(async () => { const result = await deleteDayTask(task.id); if (!result.error) onDelete(); })}><div className="flex items-center gap-2"><label className="sr-only" htmlFor={`day-task-time-${task.id}`}>Completed time for {task.name}</label><input id={`day-task-time-${task.id}`} type="time" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><Button size="sm" onClick={save} isLoading={pending} disabled={!time}>Save time</Button></div></TaskShell>; }

function YesNoTask({ task, onChange, onDelete }: TaskProps) { const [pending, startTransition] = useTransition(); const completed = Boolean(task.completed_at); const toggle = () => startTransition(async () => { const result = await setDayTaskCompleted(task.id, !completed); if (result.data) onChange(result.data as DayTask); }); return <TaskShell task={task} pending={pending} onDelete={() => startTransition(async () => { const result = await deleteDayTask(task.id); if (!result.error) onDelete(); })}><Button size="sm" variant={completed ? 'secondary' : 'primary'} onClick={toggle} isLoading={pending}>{completed ? 'Completed' : 'Mark complete'}</Button></TaskShell>; }

function TaskShell({ task, pending, onDelete, children }: { task: DayTask; pending: boolean; onDelete: () => void; children: React.ReactNode }) { const complete = task.type === 'time' ? Boolean(task.completed_time) : task.type === 'yes_no' ? Boolean(task.completed_at) : (task.current_value ?? 0) >= (task.target_value ?? 1); return <article aria-busy={pending || undefined} className={`rounded-2xl border p-4 transition-colors ${complete ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]' : 'border-[var(--border)] bg-[var(--card)]'}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className={`font-medium ${complete ? 'text-[#4f735d]' : 'text-[var(--card-foreground)]'}`}>{task.name}</p><p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{task.type === 'time' ? (complete ? `Recorded at ${task.completed_time?.slice(0, 5)}` : 'Record a clock time') : task.type === 'yes_no' ? (complete ? 'Completed' : 'Simple completion check') : `Track progress${complete ? ' · completed' : ''}`}</p></div><div className="flex items-center justify-between gap-2 sm:justify-end">{children}<button onClick={onDelete} disabled={pending} aria-label={`Delete ${task.name}`} className="interaction-target inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] dark:hover:bg-red-950/30"><span aria-hidden="true" className="text-xl leading-none">×</span></button></div></div></article>; }
