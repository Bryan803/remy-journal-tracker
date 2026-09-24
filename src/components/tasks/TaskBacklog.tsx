'use client';

import { Select } from '@/components/ui/Select';

import { useState, useTransition, type DragEvent, type FormEvent } from 'react';
import { createTask, deleteTask, promoteTask, reorderTasks, suggestTasks, updateTask } from '@/actions/tasks';
import { moveTask } from '@/lib/tasks';
import { Button, Modal, ModalFooter } from '@/components/ui';
import type { DayTaskType, Task } from '@/types/database';

export function TaskBacklog({ initialTasks, todayKey }: { initialTasks: Task[]; todayKey: string }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [name, setName] = useState('');
  const [effort, setEffort] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const [promoting, setPromoting] = useState<Task | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'status'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const report = (error: { message?: string } | null | undefined, success: string) => setMessage(error ? { kind: 'error', text: error.message ?? 'Something went wrong.' } : { kind: 'status', text: success });
  const saveOrder = (next: Task[], movedId: string) => {
    const previous = tasks;
    setTasks(next);
    startTransition(async () => {
      const result = await reorderTasks(next.map((task) => task.id), movedId);
      if (result.error || !result.data) setTasks(previous);
      else setTasks(result.data);
      report(result.error, 'Order saved.');
    });
  };
  const move = (taskId: string, targetIndex: number) => {
    const next = moveTask(tasks, taskId, targetIndex);
    if (next.some((task, index) => task.id !== tasks[index]?.id)) saveOrder(next, taskId);
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await createTask({ name, effort: effort ? Number(effort) : null });
      if (result.data) {
        setTasks((current) => [...current, result.data!]);
        setName('');
        setEffort('');
      }
      report(result.error, 'Task added.');
    });
  };

  return <>
    <section aria-labelledby="task-backlog-heading" className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_10px_30px_rgb(48_61_52_/_0.06)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-medium text-[#6c8777]">Undated tasks</p><h1 id="task-backlog-heading" className="mt-1 text-2xl font-semibold">Task backlog</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">Keep loose tasks here, easiest at the top. Drag a task or use the arrow buttons to set its position.</p></div>
        <Button type="button" variant="secondary" disabled={pending || tasks.length < 2} onClick={() => startTransition(async () => { const result = await suggestTasks(); if (result.data) setTasks(result.data); report(result.error, 'Unpinned tasks sorted by effort and age.'); })}>Suggest order</Button>
      </div>

      <form onSubmit={add} className="mt-6 grid gap-3 rounded-2xl bg-[var(--secondary)] p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
        <label className="text-sm font-medium">Task name<input autoFocus value={name} maxLength={200} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label>
        <label className="text-sm font-medium">Effort (optional)<Select value={effort} onChange={(event) => setEffort(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value="">Not set</option>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} / 5</option>)}</Select></label>
        <Button type="submit" disabled={!name.trim()} isLoading={pending}>Add task</Button>
      </form>

      {message && <p className={`mt-4 rounded-xl px-3 py-2 text-sm ${message.kind === 'error' ? 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-200' : 'bg-[var(--primary-soft)] text-[var(--primary)]'}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>}

      {tasks.length === 0 ? <p className="mt-6 rounded-2xl border border-dashed border-[var(--border)] px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">Your backlog is clear.</p> : <ol className="mt-6 space-y-3">{tasks.map((task, index) => <li key={task.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (draggedId) move(draggedId, index); setDraggedId(null); }}>
        <article className={`rounded-2xl border bg-[var(--background)] p-3 transition-colors ${draggedId === task.id ? 'border-[var(--primary)] opacity-60' : 'border-[var(--border)]'}`}>
          {editing?.id === task.id ? <EditTaskForm task={editing} pending={pending} onCancel={() => setEditing(null)} onSave={(input) => startTransition(async () => { const result = await updateTask(task.id, input); if (result.data) { setTasks((current) => current.map((item) => item.id === task.id ? result.data! : item)); setEditing(null); } report(result.error, 'Task updated.'); })} /> : <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button type="button" draggable onDragStart={(event: DragEvent<HTMLButtonElement>) => { setDraggedId(task.id); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDraggedId(null)} aria-label={`Drag ${task.name}`} className="interaction-target flex min-h-11 shrink-0 cursor-grab items-center justify-center rounded-xl px-3 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] active:cursor-grabbing"><DragHandleIcon /></button>
            <div className="min-w-0 flex-1"><p className="break-words font-medium">{task.name}</p><div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--muted-foreground)]">{task.effort && <span className="rounded-full bg-[var(--secondary)] px-2 py-1">Effort {task.effort}/5</span>}{task.is_manually_ranked && <span className="rounded-full bg-[var(--primary-soft)] px-2 py-1 text-[var(--primary)]">Manual position</span>}</div></div>
            <div className="grid grid-cols-3 gap-2 sm:flex">
              <button type="button" disabled={pending || index === 0} onClick={() => move(task.id, index - 1)} aria-label={`Move ${task.name} up`} className="interaction-target min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] disabled:opacity-40">↑</button>
              <button type="button" disabled={pending || index === tasks.length - 1} onClick={() => move(task.id, index + 1)} aria-label={`Move ${task.name} down`} className="interaction-target min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] disabled:opacity-40">↓</button>
              <Button type="button" size="sm" variant="secondary" aria-label={`Schedule ${task.name}`} onClick={() => setPromoting(task)}>Schedule</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Edit ${task.name}`} onClick={() => setEditing(task)}>Edit</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Delete ${task.name}`} disabled={pending} onClick={() => { if (!window.confirm(`Delete “${task.name}”?`)) return; startTransition(async () => { const result = await deleteTask(task.id); if (!result.error) setTasks((current) => current.filter((item) => item.id !== task.id)); report(result.error, 'Task deleted.'); }); }}>Delete</Button>
            </div>
          </div>}
        </article>
      </li>)}</ol>}
    </section>
    <PromoteTaskModal task={promoting} todayKey={todayKey} pending={pending} onClose={() => setPromoting(null)} onPromote={(input) => { if (!promoting) return; startTransition(async () => { const result = await promoteTask(promoting.id, input); if (result.data) { setTasks((current) => current.filter((item) => item.id !== promoting.id)); setPromoting(null); } report(result.error, result.error ? '' : `Scheduled for ${input.taskDate}.`); }); }} />
  </>;
}

function EditTaskForm({ task, pending, onCancel, onSave }: { task: Task; pending: boolean; onCancel: () => void; onSave: (input: { name: string; effort: number | null }) => void }) {
  const [name, setName] = useState(task.name); const [effort, setEffort] = useState(task.effort?.toString() ?? '');
  return <form onSubmit={(event) => { event.preventDefault(); onSave({ name, effort: effort ? Number(effort) : null }); }} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end"><label className="text-sm font-medium">Task name<input autoFocus value={name} maxLength={200} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="text-sm font-medium">Effort<Select value={effort} onChange={(event) => setEffort(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3"><option value="">Not set</option>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} / 5</option>)}</Select></label><div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" size="sm" isLoading={pending} disabled={!name.trim()}>Save</Button></div></form>;
}

function PromoteTaskModal({ task, todayKey, pending, onClose, onPromote }: { task: Task | null; todayKey: string; pending: boolean; onClose: () => void; onPromote: (input: { taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) => void }) {
  const [date, setDate] = useState(todayKey); const [type, setType] = useState<DayTaskType>('yes_no'); const [target, setTarget] = useState(1); const [unit, setUnit] = useState('times');
  return <Modal isOpen={Boolean(task)} onClose={onClose} title={`Schedule ${task?.name ?? 'task'}`}><form onSubmit={(event) => { event.preventDefault(); onPromote({ taskDate: date, type, ...(type === 'track' ? { targetValue: target, targetUnit: unit } : {}) }); }} className="space-y-4"><label className="block text-sm font-medium">Date<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="block text-sm font-medium">Day-task type<Select value={type} onChange={(event) => setType(event.target.value as DayTaskType)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3"><option value="yes_no">Yes / No</option><option value="track">Track progress</option><option value="time">Time entry</option></Select></label>{type === 'track' && <div className="grid grid-cols-2 gap-3"><label className="text-sm font-medium">Target<input type="number" min="1" step="1" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="text-sm font-medium">Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label></div>}<ModalFooter><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" isLoading={pending} disabled={!date || (type === 'track' && target <= 0)}>Add to day</Button></ModalFooter></form></Modal>;
}

function DragHandleIcon() {
  return <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="6" cy="5" r="1.5" /><circle cx="14" cy="5" r="1.5" /><circle cx="6" cy="10" r="1.5" /><circle cx="14" cy="10" r="1.5" /><circle cx="6" cy="15" r="1.5" /><circle cx="14" cy="15" r="1.5" /></svg>;
}
