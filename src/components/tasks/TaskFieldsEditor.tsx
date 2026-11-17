'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AutoTextarea } from '@/components/ui/AutoTextarea';
import { MAX_TAG_LENGTH, MAX_TAGS, TASK_NAME_MAX, TASK_PRIORITIES, normalizeTags, type TaskPriority } from '@/lib/tasks/fields';

export interface TaskFieldsValue {
  name: string;
  /** '' when not set, otherwise '1'..'5'. Not editable here: an imported value is carried through untouched. */
  effort: string;
  /** '' when not set, otherwise YYYY-MM-DD. */
  due_date: string;
  tags: string[];
  priority: TaskPriority;
  /** The note field is shown only when this is present (the import review has no note). */
  note?: string;
}

const PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High' };
const inputClass = 'mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
// Wrapping fields: one 24px line plus padding matches the 44px single-line fields.
const textClass = `${inputClass} block py-2.5 leading-6`;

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

export interface TaskFieldsEditorProps {
  idPrefix: string;
  value: TaskFieldsValue;
  onChange: (next: TaskFieldsValue) => void;
  /** Called when the name or the note loses focus, for callers that save as you go. */
  onCommit?: (field: 'name' | 'note') => void;
  /** Inline messages shown under the name or the note. */
  errors?: { name?: string; note?: string };
  /** Notepad look: the name and note drop their visible labels and read as a title and its text. */
  notepad?: boolean;
  /** Rendered between the note and the remaining fields. */
  children?: ReactNode;
}

/** Controlled editor for the editable task fields (name, optional note, due date, priority, tags). */
export function TaskFieldsEditor({ idPrefix, value, onChange, onCommit, errors, notepad = false, children }: TaskFieldsEditorProps) {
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

  const labelClass = notepad ? 'sr-only' : undefined;

  // grid-cols-1 (minmax(0, 1fr)) keeps a long unbroken word in an auto-sizing field from widening the column.
  return <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
    <div className="text-sm font-medium sm:col-span-2">
      <label htmlFor={`${idPrefix}-name`} className={labelClass}>Task name</label>
      <AutoTextarea
        id={`${idPrefix}-name`}
        required
        value={value.name}
        maxLength={TASK_NAME_MAX}
        enterKeyHint="done"
        placeholder={notepad ? 'Task name' : undefined}
        aria-invalid={errors?.name ? true : undefined}
        aria-describedby={errors?.name ? `${idPrefix}-name-error` : undefined}
        // A name is one line of text that wraps: line breaks become spaces and Enter finishes the edit.
        onChange={(event) => set({ name: event.target.value.replace(/\s*\n\s*/g, ' ') })}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur(); } }}
        onBlur={() => onCommit?.('name')}
        className={`${textClass} ${notepad ? 'mt-0 text-base font-semibold' : ''}`}
      />
      {errors?.name && <p id={`${idPrefix}-name-error`} role="alert" className="mt-1.5 text-sm font-normal text-[var(--danger)]">{errors.name}</p>}
    </div>
    {value.note !== undefined && <div className="text-sm font-medium sm:col-span-2">
      <label htmlFor={`${idPrefix}-note`} className={labelClass}>Note</label>
      <AutoTextarea
        id={`${idPrefix}-note`}
        rows={3}
        value={value.note}
        placeholder={notepad ? 'Add a note…' : undefined}
        aria-invalid={errors?.note ? true : undefined}
        aria-describedby={errors?.note ? `${idPrefix}-note-error` : undefined}
        onChange={(event) => set({ note: event.target.value })}
        onBlur={() => onCommit?.('note')}
        className={`${textClass} max-h-[40dvh] min-h-24 overflow-y-auto font-normal ${notepad ? 'mt-0' : ''} ${errors?.note ? 'border-[var(--danger)]' : ''}`}
      />
      {errors?.note && <p id={`${idPrefix}-note-error`} role="alert" className="mt-1.5 text-sm font-normal text-[var(--danger)]">{errors.note}</p>}
    </div>}
    {children && <div className="min-w-0 sm:col-span-2">{children}</div>}
    <label className="text-sm font-medium" htmlFor={`${idPrefix}-due`}>Due date
      <input id={`${idPrefix}-due`} type="date" value={value.due_date} onChange={(event) => set({ due_date: event.target.value })} className={inputClass} />
    </label>
    <div role="radiogroup" aria-label="Priority">
      <span className="block text-sm font-medium" aria-hidden="true">Priority</span>
      <div className="mt-1.5 flex w-full gap-1 rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1">
        {TASK_PRIORITIES.map((priority, index) => {
          const selected = value.priority === priority;
          return <button key={priority} ref={(node) => { priorityRefs.current[index] = node; }} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} onClick={() => set({ priority })} onKeyDown={(event) => onPriorityKeyDown(event, index)} className={`min-h-11 min-w-0 flex-1 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${selected ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>{PRIORITY_LABELS[priority]}</button>;
        })}
      </div>
    </div>
    <div className="text-sm font-medium sm:col-span-2">
      <label htmlFor={`${idPrefix}-tag`}>Tags</label>
      <div className="mt-1.5 flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] px-2 py-1 focus-within:ring-2 focus-within:ring-[var(--ring)]">
        {value.tags.map((tag) => <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--secondary)] py-0.5 pl-2.5 pr-0.5 text-xs text-[var(--foreground)]"><span className="min-w-0 break-all">#{tag}</span><button type="button" aria-label={`Remove tag ${tag}`} onClick={() => set({ tags: value.tags.filter((item) => item !== tag) })} className="interaction-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><span aria-hidden="true">×</span></button></span>)}
        <input id={`${idPrefix}-tag`} aria-label="Add tag" aria-describedby={tagError ? `${idPrefix}-tag-error` : undefined} value={draft} onChange={(event) => { setDraft(event.target.value); if (tagError) setTagError(null); }} onKeyDown={onTagKeyDown} onBlur={() => commitDraft(draft)} placeholder={value.tags.length ? '' : 'Type a tag, press Enter'} className="min-h-11 min-w-[8rem] flex-1 bg-transparent px-1 text-sm placeholder:text-[var(--muted-foreground)] focus-visible:outline-none" />
      </div>
      {tagError && <p id={`${idPrefix}-tag-error`} role="alert" className="mt-1 text-xs text-[var(--danger)]">{tagError}</p>}
    </div>
  </div>;
}
