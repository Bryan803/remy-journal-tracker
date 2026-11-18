'use client';

import Link from 'next/link';
import type { CSSProperties, ReactNode, Ref } from 'react';
import { LateBadge } from '@/components/ui/LateBadge';
import { StatusMark } from '@/components/ui/StatusMark';
import { breakAwareDaysLate } from '@/lib/breaks';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import type { ListTask, ListTaskStatus } from '@/lib/tasks/list';

const shortDate = (dateKey: string) => formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' });

const CONTROL = 'interaction-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]';

export interface TaskRowProps {
  task: ListTask;
  status: ListTaskStatus;
  /** Today in the profile time zone: drives the "Today" chip and the late badge. */
  todayKey: string;
  onToggle: (done: boolean) => void;
  onOpen: () => void;
  /** Reorder handle supplied by a sortable parent; rendered at the end of the row. */
  dragHandle?: ReactNode;
  /** Tighter vertical rhythm for short lists outside the Tasks page. */
  compact?: boolean;
  /** Break day keys: they never count toward the late badge. */
  breakDays?: ReadonlySet<string>;
  /** The row is still being saved: shown, but it cannot be ticked or opened yet. */
  pending?: boolean;
  /** Set by a sortable parent: the row element, and the style and classes that move it while reordering. */
  rowRef?: Ref<HTMLLIElement>;
  rowStyle?: CSSProperties;
  rowClassName?: string;
}

/**
 * TaskRow — one line of the task list: a control, the name, then metadata only when present.
 *
 * Control: plain and linked yes/no tasks get a tick box. Linked tracked/timed tasks cannot be ticked
 * here, so the control shows their progress and links to the task on its day.
 * The row body is its own button (a sibling of the control, never nested) that opens the task.
 */
export function TaskRow({ task, status, todayKey, onToggle, onOpen, dragHandle, compact = false, breakDays, pending = false, rowRef, rowStyle, rowClassName = '' }: TaskRowProps) {
  const { done } = status;
  const lateDays = task.due_date && !done ? breakAwareDaysLate(task.due_date, todayKey, breakDays) : 0;
  const showProgress = status.kind === 'scheduled_typed' && status.progressLabel;
  const hasMeta = task.priority !== 'normal' || Boolean(task.due_date) || status.itemsTotal > 0 || Boolean(task.note) || task.tags.length > 0 || Boolean(status.scheduledDate);

  return (
    <li ref={rowRef} style={rowStyle} data-row-id={task.id} aria-busy={pending || undefined} className={`grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-1 py-0.5 transition-opacity duration-200 motion-reduce:transition-none ${pending ? 'opacity-60' : ''} ${rowClassName}`}>
      {status.kind === 'scheduled_typed' && status.scheduledDate ? (
        <Link
          href={`/day/${status.scheduledDate}`}
          aria-label={`${task.name}: ${status.progressLabel ?? 'in progress'}. Open on its day`}
          className={`${CONTROL} hover:bg-[var(--secondary)]`}
        >
          {done ? <StatusMark done size={22} /> : <ProgressRing fraction={progressFraction(task)} />}
        </Link>
      ) : (
        <button
          type="button"
          disabled={pending}
          aria-label={done ? `Mark ${task.name} incomplete` : `Mark ${task.name} complete`}
          onClick={() => onToggle(!done)}
          className={`${CONTROL} hover:bg-[var(--secondary)]`}
        >
          <StatusMark done={done} size={22} />
        </button>
      )}

      <button
        type="button"
        disabled={pending}
        onClick={onOpen}
        className={`min-h-11 min-w-0 rounded-xl px-1.5 text-left transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] disabled:cursor-default ${compact ? 'py-2' : 'py-2.5'}`}
      >
        <span
          data-task-name
          className={`line-clamp-3 break-words leading-6 ${done ? 'text-[var(--muted-foreground)] line-through decoration-[color-mix(in_srgb,var(--muted-foreground)_55%,transparent)]' : 'text-[var(--card-foreground)]'}`}
        >
          {task.name}
        </span>
        {hasMeta && (
          <span data-testid="task-row-meta" className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs leading-5 text-[var(--muted-foreground)]">
            {task.priority !== 'normal' && (
              <span className={task.priority === 'high' && !done ? 'font-semibold text-[var(--danger)]' : 'font-medium'}>
                {task.priority === 'high' ? 'High' : 'Low'}<span className="sr-only"> priority</span>
              </span>
            )}
            {task.due_date && <span className="whitespace-nowrap"><span className="sr-only">Due </span>{shortDate(task.due_date)}</span>}
            <LateBadge days={lateDays} />
            {status.itemsTotal > 0 && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                <ChecklistIcon />{status.itemsDone}/{status.itemsTotal}<span className="sr-only"> items done</span>
              </span>
            )}
            {task.note && <span className="inline-flex items-center"><NoteIcon /><span className="sr-only">Has a note</span></span>}
            {task.tags.map((tag) => <span key={tag} className="break-all">#{tag}</span>)}
            {showProgress && <span className="whitespace-nowrap font-medium tabular-nums text-[var(--card-foreground)]">{status.progressLabel}</span>}
            {status.scheduledDate && <ScheduledChip date={status.scheduledDate} todayKey={todayKey} carriedOver={status.carriedOver} done={done} />}
          </span>
        )}
      </button>

      {dragHandle ?? <span aria-hidden="true" />}
    </li>
  );
}

function ScheduledChip({ date, todayKey, carriedOver, done }: { date: string; todayKey: string; carriedOver: boolean; done: boolean }) {
  const isToday = date === todayKey;
  const tone = done
    ? 'border-[var(--border)]'
    : carriedOver
      ? 'border-[color-mix(in_srgb,var(--warning)_30%,transparent)] bg-[var(--warning-soft)] text-[color-mix(in_srgb,var(--warning)_80%,var(--foreground))]'
      : isToday
        ? 'border-transparent bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)]';
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-medium ${tone}`}>
      <CalendarIcon />
      {!carriedOver && <span className="sr-only">Scheduled </span>}
      {carriedOver ? `Carried over from ${shortDate(date)}` : isToday ? 'Today' : shortDate(date)}
    </span>
  );
}

function progressFraction(task: ListTask): number {
  const dayTask = task.dayTask;
  if (!dayTask || dayTask.type !== 'track') return 0;
  const target = dayTask.target_value ?? 1;
  if (target <= 0) return 0;
  return Math.min(1, Math.max(0, (dayTask.current_value ?? 0) / target));
}

/** Same footprint as StatusMark's ring, but dashed (not tickable here) with the progress drawn over it. */
function ProgressRing({ fraction }: { fraction: number }) {
  const circumference = 2 * Math.PI * 8;
  return (
    <svg viewBox="0 0 26 26" width={22} height={22} fill="none" aria-hidden="true" className="text-[var(--muted-foreground)]">
      <circle cx="13" cy="13" r="8" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.2 2.83" />
      {fraction > 0 && <circle cx="13" cy="13" r="8" stroke="var(--primary)" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${fraction * circumference} ${circumference}`} transform="rotate(-90 13 13)" />}
    </svg>
  );
}

const ICON = { className: 'h-3.5 w-3.5 shrink-0', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function ChecklistIcon() {
  return <svg {...ICON}><path d="M2.5 4.5l1.2 1.2L5.8 3.5M2.5 10.5l1.2 1.2 2.1-2.2M8.5 4.5h5M8.5 10.5h5" /></svg>;
}

function NoteIcon() {
  return <svg {...ICON}><path d="M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.4" /></svg>;
}

function CalendarIcon() {
  return <svg {...ICON}><path d="M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2.5v3M10.5 2.5v3" /></svg>;
}
