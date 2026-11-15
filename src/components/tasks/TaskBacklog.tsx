'use client';

import Link from 'next/link';
import { Select } from '@/components/ui/Select';
import { DateChips } from '@/components/ui/DateChips';
import { formatCalendarDateKey } from '@/lib/calendar-date';

import { useMemo, useRef, useState, useTransition, type DragEvent, type FormEvent } from 'react';
import { createTask, deleteTask, importTasks, promoteTask, reorderTasks, suggestTasks, updateTask } from '@/actions/tasks';
import { moveTask } from '@/lib/tasks';
import { parseTaskList, serializeTaskList, type TaskListFormat } from '@/lib/tasks/io';
import { Button, Modal, ModalFooter, ConfirmModal, buttonClass } from '@/components/ui';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { LateBadge } from '@/components/ui/LateBadge';
import { breakAwareDaysLate } from '@/lib/breaks';
import { TaskFieldsEditor, toTaskInput, type TaskFieldsValue } from '@/components/tasks/TaskFieldsEditor';
import { ImportReviewList, findDuplicates, type ReviewItem } from '@/components/tasks/ImportReviewList';
import type { DayTaskType, Task } from '@/types/database';

export function TaskBacklog({ initialTasks, todayKey, breakDays }: { initialTasks: Task[]; todayKey: string; /** Break day keys: they never count toward Late badges. */ breakDays?: readonly string[] }) {
  const breakSet = useMemo(() => new Set(breakDays ?? []), [breakDays]);
  const [tasks, setTasks] = useState(initialTasks);
  const [name, setName] = useState('');
  const [effort, setEffort] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const [promoting, setPromoting] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'status'; text: string; viewDate?: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importKey, setImportKey] = useState(0);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const exportBacklog = (format: TaskListFormat) => {
    const text = serializeTaskList(tasks.map((task) => ({ name: task.name, effort: task.effort, priority: task.priority, due_date: task.due_date, tags: task.tags })), format);
    const extension = format === 'md' ? 'md' : format;
    const blob = new Blob([text], { type: format === 'csv' ? 'text/csv' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `remy-backlog.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const report = (error: { message?: string } | null | undefined, success: string, viewDate?: string) => setMessage(error ? { kind: 'error', text: error.message ?? 'Something went wrong.' } : { kind: 'status', text: success, viewDate });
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

  const allTags = useMemo(() => [...new Set(tasks.flatMap((task) => task.tags ?? []))].sort(), [tasks]);
  const activeTag = tagFilter && allTags.includes(tagFilter) ? tagFilter : null;
  const visible = activeTag ? tasks.filter((task) => task.tags?.includes(activeTag)) : tasks;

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
        <div><h1 id="task-backlog-heading" className="text-2xl font-semibold">Task backlog</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">Keep loose tasks here, easiest at the top. Drag a task or use the arrow buttons to set its position.</p></div>
        {/* Phones: History + overflow on one row, Suggest order + Import sharing the next. sm+: one row in DOM order. */}
        <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Link href="/tasks/history" className={buttonClass('ghost', 'sm', { className: 'order-1 justify-self-start sm:order-none' })}>History</Link>
          <Button type="button" variant="secondary" disabled={pending || tasks.length < 2} className="order-3 w-full sm:order-none sm:w-auto" onClick={() => startTransition(async () => { const result = await suggestTasks(); if (result.data) setTasks(result.data); report(result.error, 'Unpinned tasks sorted by effort and age.'); })}>Suggest order</Button>
          <Button type="button" variant="secondary" className="order-4 w-full sm:order-none sm:w-auto" onClick={() => { setImportKey((key) => key + 1); setImportOpen(true); }}>Import</Button>
          <span className="order-2 justify-self-end sm:order-none"><ActionMenu label="Export backlog" items={[
            { label: 'Export as text (.txt)', onSelect: () => exportBacklog('txt'), disabled: tasks.length === 0 },
            { label: 'Export as Markdown (.md)', onSelect: () => exportBacklog('md'), disabled: tasks.length === 0 },
            { label: 'Export as spreadsheet (.csv)', onSelect: () => exportBacklog('csv'), disabled: tasks.length === 0 },
          ]} /></span>
        </div>
      </div>

      <form onSubmit={add} className="mt-6 grid gap-3 rounded-2xl bg-[var(--secondary)] p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
        <label className="text-sm font-medium">Task name<input autoFocus value={name} maxLength={200} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label>
        <label className="text-sm font-medium">Effort (optional)<Select value={effort} onChange={(event) => setEffort(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value="">Not set</option>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} / 5</option>)}</Select></label>
        <Button type="submit" disabled={!name.trim()} isLoading={pending}>Add task</Button>
      </form>

      {message && <p className={`mt-4 rounded-xl px-3 py-2 text-sm ${message.kind === 'error' ? 'border border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[var(--danger-soft)] text-[var(--danger)]' : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}{message.viewDate && <> · <Link href={`/?date=${message.viewDate}`} className="font-semibold underline underline-offset-2">View</Link></>}</p>}

      {allTags.length > 0 && <div role="group" aria-label="Filter by tag" className="mt-6 flex flex-wrap gap-2">
        {[null, ...allTags].map((tag) => <button key={tag ?? 'all'} type="button" aria-pressed={activeTag === tag} onClick={() => setTagFilter(tag)} className={`interaction-target min-h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${activeTag === tag ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)]' : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>{tag ? `#${tag}` : 'All'}</button>)}
      </div>}

      {tasks.length === 0 ? <p className="mt-6 rounded-2xl border border-dashed border-[var(--border)] px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">Your backlog is clear.</p> : <ol className="mt-6 space-y-3">{visible.map((task, vIndex) => { const index = tasks.indexOf(task); const prev = visible[vIndex - 1]; const next = visible[vIndex + 1]; return <li key={task.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (draggedId) move(draggedId, index); setDraggedId(null); }}>
        <article className={`rounded-2xl border bg-[var(--background)] p-3 transition-colors ${draggedId === task.id ? 'border-[var(--primary)] opacity-60' : 'border-[var(--border)]'}`}>
          {editing?.id === task.id ? <EditTaskForm task={editing} pending={pending} onCancel={() => setEditing(null)} onSave={(input) => startTransition(async () => { const result = await updateTask(task.id, input); if (result.data) { setTasks((current) => current.map((item) => item.id === task.id ? result.data! : item)); setEditing(null); } report(result.error, 'Task updated.'); })} /> : <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button type="button" draggable onDragStart={(event: DragEvent<HTMLButtonElement>) => { setDraggedId(task.id); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDraggedId(null)} aria-label={`Drag ${task.name}`} className="interaction-target flex min-h-11 shrink-0 cursor-grab items-center justify-center rounded-xl px-3 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] active:cursor-grabbing"><DragHandleIcon /></button>
            <div className="min-w-0 flex-1"><p className="break-words font-medium">{task.name}</p><div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--muted-foreground)]">{task.effort && <span className="rounded-full bg-[var(--secondary)] px-2 py-1">Effort {task.effort}/5</span>}{task.priority && task.priority !== 'normal' && <span className={`rounded-full px-2 py-1 font-semibold ${task.priority === 'high' ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : 'bg-[var(--secondary)]'}`}>{task.priority === 'high' ? 'High priority' : 'Low priority'}</span>}{task.due_date && <span className="rounded-full bg-[var(--secondary)] px-2 py-1">Due {formatCalendarDateKey(task.due_date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>}{task.due_date && <LateBadge days={breakAwareDaysLate(task.due_date, todayKey, breakSet)} />}{task.tags?.map((tag) => <span key={tag} className="rounded-full bg-[var(--secondary)] px-2 py-1">#{tag}</span>)}{task.is_manually_ranked && <span className="rounded-full bg-[var(--primary-soft)] px-2 py-1 text-[var(--primary)]">Manual position</span>}</div></div>
            <div className="grid grid-cols-3 gap-2 sm:flex">
              <button type="button" disabled={pending || !prev} onClick={() => prev && move(task.id, tasks.indexOf(prev))} aria-label={`Move ${task.name} up`} className="interaction-target min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] disabled:opacity-40">↑</button>
              <button type="button" disabled={pending || !next} onClick={() => next && move(task.id, tasks.indexOf(next))} aria-label={`Move ${task.name} down`} className="interaction-target min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] disabled:opacity-40">↓</button>
              <Button type="button" size="sm" variant="secondary" aria-label={`Schedule ${task.name}`} onClick={() => setPromoting(task)}>Schedule</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Edit ${task.name}`} onClick={() => setEditing(task)}>Edit</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Delete ${task.name}`} disabled={pending} onClick={() => setDeleting(task)}>Delete</Button>
            </div>
          </div>}
        </article>
      </li>; })}</ol>}
    </section>
    <ConfirmModal open={Boolean(deleting)} title="Delete task?" pending={pending} onClose={() => setDeleting(null)} onConfirm={() => { const target = deleting; if (!target) return; startTransition(async () => { const result = await deleteTask(target.id); if (!result.error) setTasks((current) => current.filter((item) => item.id !== target.id)); setDeleting(null); report(result.error, 'Task deleted.'); }); }}>
      Delete <span className="font-semibold text-[var(--foreground)]">{deleting?.name}</span>? This cannot be undone.
    </ConfirmModal>
    <PromoteTaskModal task={promoting} todayKey={todayKey} pending={pending} onClose={() => setPromoting(null)} onPromote={(input) => { if (!promoting) return; startTransition(async () => { const result = await promoteTask(promoting.id, input); if (result.data) { setTasks((current) => current.filter((item) => item.id !== promoting.id)); setPromoting(null); } report(result.error, result.error ? '' : `Added to ${formatCalendarDateKey(input.taskDate, { weekday: 'short', day: 'numeric', month: 'short' })}`, result.error ? undefined : input.taskDate); }); }} />
    <BacklogImportModal key={importKey} isOpen={importOpen} pending={pending} existingNames={tasks.map((task) => task.name)} onClose={() => setImportOpen(false)} onImport={(items) => startTransition(async () => {
      const result = await importTasks(items);
      if (result.error || !result.data) { report(result.error, ''); return; }
      if (result.data.tasks.length) setTasks((current) => [...current, ...result.data!.tasks]);
      setImportOpen(false);
      const { inserted, skipped, invalid } = result.data;
      report(null, `Imported ${inserted} new · ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped · ${invalid} invalid.`);
    })} />
  </>;
}

function EditTaskForm({ task, pending, onCancel, onSave }: { task: Task; pending: boolean; onCancel: () => void; onSave: (input: ReturnType<typeof toTaskInput>) => void }) {
  const [value, setValue] = useState<TaskFieldsValue>({ name: task.name, effort: task.effort?.toString() ?? '', due_date: task.due_date ?? '', tags: task.tags ?? [], priority: task.priority ?? 'normal' });
  return <form onSubmit={(event) => { event.preventDefault(); onSave(toTaskInput(value)); }} className="space-y-3">
    <TaskFieldsEditor idPrefix={`edit-${task.id}`} value={value} onChange={setValue} autoFocusName />
    <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" size="sm" isLoading={pending} disabled={!value.name.trim()}>Save</Button></div>
  </form>;
}

function PromoteTaskModal({ task, todayKey, pending, onClose, onPromote }: { task: Task | null; todayKey: string; pending: boolean; onClose: () => void; onPromote: (input: { taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) => void }) {
  const [date, setDate] = useState(todayKey); const [type, setType] = useState<DayTaskType>('yes_no'); const [target, setTarget] = useState(1); const [unit, setUnit] = useState('times');
  return <Modal isOpen={Boolean(task)} onClose={onClose} title={`Schedule ${task?.name ?? 'task'}`}><form onSubmit={(event) => { event.preventDefault(); onPromote({ taskDate: date, type, ...(type === 'track' ? { targetValue: target, targetUnit: unit } : {}) }); }} className="space-y-4"><label className="block text-sm font-medium">Date<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><div className="-mt-1"><DateChips todayKey={todayKey} value={date} onSelect={setDate} /></div><label className="block text-sm font-medium">Day-task type<Select value={type} onChange={(event) => setType(event.target.value as DayTaskType)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3"><option value="yes_no">Yes / No</option><option value="track">Track progress</option><option value="time">Time entry</option></Select></label>{type === 'track' && <div className="grid grid-cols-2 gap-3"><label className="text-sm font-medium">Target<input type="number" min="0.01" step="0.01" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label><label className="text-sm font-medium">Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3" /></label></div>}<ModalFooter><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" isLoading={pending} disabled={!date || (type === 'track' && target <= 0)}>Add to day</Button></ModalFooter></form></Modal>;
}

type ImportItem = { name: string; effort: number | null; due_date: string | null; tags: string[]; priority: 'low' | 'normal' | 'high' };

function BacklogImportModal({ isOpen, pending, existingNames, onClose, onImport }: { isOpen: boolean; pending: boolean; existingNames: string[]; onClose: () => void; onImport: (items: ImportItem[]) => void }) {
  const [step, setStep] = useState<'paste' | 'review'>('paste');
  const [format, setFormat] = useState<TaskListFormat>('auto');
  const [text, setText] = useState('');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const nextKey = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const duplicates = findDuplicates(items, existingNames);
  const included = items.filter((item, index) => !duplicates[index] && item.value.name.trim());

  const readFile = (file: File) => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv')) setFormat('csv');
    else if (lower.endsWith('.md')) setFormat('md');
    else setFormat('auto');
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const review = () => {
    const parsed = parseTaskList(text, format);
    setErrors(parsed.errors);
    setItems(parsed.items.map((item) => ({ key: nextKey.current++, value: { name: item.name, effort: item.effort ? String(item.effort) : '', due_date: item.due_date ?? '', tags: item.tags ?? [], priority: item.priority ?? 'normal' } })));
    setStep('review');
  };

  return <Modal isOpen={isOpen} onClose={onClose} title={step === 'paste' ? 'Import tasks' : 'Review tasks'}>
    {step === 'paste' ? <>
      <div className="space-y-4">
        <label className="block text-sm font-medium">Format<Select value={format} onChange={(event) => setFormat(event.target.value as TaskListFormat)} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3"><option value="auto">Auto-detect</option><option value="txt">Plain text — name | 1–5</option><option value="md">Markdown checklist</option><option value="csv">Spreadsheet (CSV)</option></Select></label>
        <div>
          <input ref={fileRef} type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) readFile(file); event.target.value = ''; }} />
          <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>Choose a file…</Button>
          <span className="ml-2 text-xs text-[var(--muted-foreground)]">or paste below, one task per line</span>
        </div>
        <label className="block text-sm font-medium">Tasks<textarea value={text} onChange={(event) => setText(event.target.value)} rows={8} placeholder={format === 'csv' ? 'name,effort\nBuy milk,3' : 'Buy milk | 3\nCall plumber'} className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-sm" /></label>
      </div>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={!text.trim()} onClick={review}>Review</Button>
      </ModalFooter>
    </> : <>
      <div className="space-y-4">
        {errors.length > 0 && <div role="alert" className="rounded-xl border border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"><p className="font-semibold">{errors.length} line{errors.length === 1 ? '' : 's'} skipped</p><ul className="mt-1 space-y-1">{errors.slice(0, 8).map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
        <ImportReviewList items={items} duplicates={duplicates} onChange={(key, value) => setItems((current) => current.map((item) => item.key === key ? { ...item, value } : item))} onRemove={(key) => setItems((current) => current.filter((item) => item.key !== key))} />
      </div>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={() => setStep('paste')}>Back</Button>
        <Button type="button" isLoading={pending} disabled={included.length === 0} onClick={() => onImport(included.map((item) => toTaskInput(item.value)))}>Import {included.length}</Button>
      </ModalFooter>
    </>}
  </Modal>;
}

function DragHandleIcon() {
  return <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="6" cy="5" r="1.5" /><circle cx="14" cy="5" r="1.5" /><circle cx="6" cy="10" r="1.5" /><circle cx="14" cy="10" r="1.5" /><circle cx="6" cy="15" r="1.5" /><circle cx="14" cy="15" r="1.5" /></svg>;
}
