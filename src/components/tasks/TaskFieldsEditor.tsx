'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { Select } from '@/components/ui/Select';
import { MAX_TAG_LENGTH, MAX_TAGS, TASK_PRIORITIES, normalizeTags, type TaskPriority } from '@/lib/tasks/fields';

export interface TaskFieldsValue {
  name: string;
  /** '' when not set, otherwise '1'..'5'. */
  effort: string;
  /** '' when not set, otherwise YYYY-MM-DD. */
  due_date: string;
  tags: string[];
  priority: TaskPriority;
}

const PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High' };
const inputClass = 'mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

/** Convert editor state to the action payload. Full field set, so updateTask never resets anything. */
export function toTaskInput(value: TaskFieldsValue) {
  return {
    name: value.name.trim(),
    effort: value.effort ? Number(value.effort) : null,
    due_date: value.due_date || null,
    tags: value.tags,
    priority: value.priority,
  };
}

/** Controlled editor for the editable task fields (name, effort, due date, tags, priority). */
export function TaskFieldsEditor({ idPrefix, value, onChange, autoFocusName = false }: { idPrefix: string; value: TaskFieldsValue; onChange: (next: TaskFieldsValue) => void; autoFocusName?: boolean }) {
  const [draft, setDraft] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);
  const set = (patch: Partial<TaskFieldsValue>) => onChange({ ...value, ...patch });
  const priorityRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Radio-group keyboard pattern: arrows move selection and focus (wrapping); only the checked radio is tabbable.
  const onPriorityKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + TASK_PRIORITIES.length) % TASK_PRIORITIES.length;
    set({ priority: TASK_PRIORITIES[next] });
    priorityRefs.current[next]?.focus();
  };

  const commitDraft = (raw: string) => {
    const text = raw.trim();
    if (!text) { setDraft(''); return; }
    try {
      const [tag] = normalizeTags(text.replace(/[,;]/g, ' ').trim());
      if (!tag) { setDraft(''); return; }
      if (value.tags.includes(tag)) { setDraft(''); setTagError(null); return; }
      if (value.tags.length >= MAX_TAGS) { setTagError(`Use at most ${MAX_TAGS} tags.`); return; }
      set({ tags: [...value.tags, tag] });
      setDraft('');
      setTagError(null);
    } catch {
      setTagError(`Tags must be ${MAX_TAG_LENGTH} characters or fewer.`);
    }
  };

  const onTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commitDraft(draft); }
    else if (event.key === 'Backspace' && !draft && value.tags.length) set({ tags: value.tags.slice(0, -1) });
  };

  return <div className="grid min-w-0 gap-3 sm:grid-cols-2">
    <label className="text-sm font-medium sm:col-span-2" htmlFor={`${idPrefix}-name`}>Task name
      <input id={`${idPrefix}-name`} required autoFocus={autoFocusName} value={value.name} maxLength={200} onChange={(event) => set({ name: event.target.value })} className={inputClass} />
    </label>
    <div className="text-sm font-medium">Effort
      <Select aria-label="Effort" value={value.effort} onChange={(event) => set({ effort: event.target.value })} className={inputClass}><option value="">Not set</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}</Select>
    </div>
    <label className="text-sm font-medium" htmlFor={`${idPrefix}-due`}>Due date
      <input id={`${idPrefix}-due`} type="date" value={value.due_date} onChange={(event) => set({ due_date: event.target.value })} className={inputClass} />
    </label>
    <div className="text-sm font-medium sm:col-span-2">
      <label htmlFor={`${idPrefix}-tag`}>Tags</label>
      <div className="mt-1.5 flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] px-2 py-1 focus-within:ring-2 focus-within:ring-[var(--ring)]">
        {value.tags.map((tag) => <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary)] py-0.5 pl-2.5 pr-0.5 text-xs text-[var(--foreground)]">#{tag}<button type="button" aria-label={`Remove tag ${tag}`} onClick={() => set({ tags: value.tags.filter((item) => item !== tag) })} className="interaction-target flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><span aria-hidden="true">×</span></button></span>)}
        <input id={`${idPrefix}-tag`} aria-label="Add tag" aria-describedby={tagError ? `${idPrefix}-tag-error` : undefined} value={draft} onChange={(event) => { setDraft(event.target.value); if (tagError) setTagError(null); }} onKeyDown={onTagKeyDown} onBlur={() => commitDraft(draft)} placeholder={value.tags.length ? '' : 'Type a tag, press Enter'} className="min-h-11 min-w-[8rem] flex-1 bg-transparent px-1 text-sm focus-visible:outline-none" />
      </div>
      {tagError && <p id={`${idPrefix}-tag-error`} role="alert" className="mt-1 text-xs text-[var(--danger)]">{tagError}</p>}
    </div>
    <div role="radiogroup" aria-label="Priority" className="sm:col-span-2">
      <span className="block text-sm font-medium" aria-hidden="true">Priority</span>
      <div className="mt-1.5 inline-flex w-full gap-1 rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1 sm:w-auto">
        {TASK_PRIORITIES.map((priority, index) => {
          const selected = value.priority === priority;
          return <button key={priority} ref={(node) => { priorityRefs.current[index] = node; }} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} onClick={() => set({ priority })} onKeyDown={(event) => onPriorityKeyDown(event, index)} className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:flex-none ${selected ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>{PRIORITY_LABELS[priority]}</button>;
        })}
      </div>
    </div>
  </div>;
}
