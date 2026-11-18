'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { TaskList } from '@/components/tasks/TaskList';
import type { ListTask } from '@/lib/tasks/list';

export interface DoneSectionProps {
  /** Done tasks to show, newest completion first (already limited to the most recent ones). */
  tasks: ListTask[];
  /** Total number of done tasks; may be larger than `tasks.length`. Defaults to `tasks.length`. */
  count?: number;
  todayKey: string;
  timeZone: string;
  onToggle: (task: ListTask, done: boolean) => void;
  onOpen: (task: ListTask) => void;
}

/** DoneSection — ticked-off tasks, tucked away under a "Done · N" toggle that starts collapsed. */
export function DoneSection({ tasks, count = tasks.length, todayKey, timeZone, onToggle, onOpen }: DoneSectionProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (count === 0) return null;

  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen((value) => !value)}
          className="interaction-target inline-flex min-h-11 items-center gap-1.5 rounded-xl py-2 pl-2 pr-3 text-sm font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}><path d="M6 3.5l4.5 4.5L6 12.5" /></svg>
          <span className="tabular-nums">Done · {count}</span>
        </button>
      </h2>
      {open && (
        <div id={panelId} className="mt-1 px-1.5 sm:px-2.5">
          <TaskList label="Done tasks" tasks={tasks} todayKey={todayKey} timeZone={timeZone} onToggle={onToggle} onOpen={onOpen} />
          <p className="mt-3 px-2 text-sm leading-6 text-[var(--muted-foreground)]">
            {count > tasks.length ? `Showing the latest ${tasks.length}. ` : ''}
            <Link href="/tasks/history" className="font-medium text-[var(--primary-text)] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">See task history for older activity</Link>
          </p>
        </div>
      )}
    </section>
  );
}
