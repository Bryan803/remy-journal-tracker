'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { TodayHabitList } from '@/components/habits';
import { DayTaskList } from '@/components/day-tasks';
import { Card } from '@/components/ui';
import { calculateDailyProgress } from '@/lib/daily-progress';
import { addCalendarDays, calendarDaysBetween, formatCalendarDateKey } from '@/lib/calendar-date';
import type { DayDetailData } from '@/lib/day-detail';

export function DayDetailWorkspace({ detail, userId }: { detail: DayDetailData; userId: string }) {
  const [completions, setCompletions] = useState(detail.completions);
  const [assignedTasks, setAssignedTasks] = useState(detail.assignedTasks);
  const progress = useMemo(() => calculateDailyProgress({ dateKey: detail.dateKey, timeZone: detail.timeZone, habits: detail.habits, completions, dayTasks: assignedTasks }), [assignedTasks, completions, detail.dateKey, detail.habits, detail.timeZone]);
  const percentage = progress.completionPercentage === null ? 'No applicable items' : `${progress.completionRate}%`;
  const status = progress.completionPercentage === null ? 'No items scheduled' : progress.completed === progress.scheduled ? 'Complete' : progress.completed === 0 ? 'Not started' : 'In progress';

  return <div className="mx-auto w-full max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
    <header className="mb-6">
      <div className="flex items-center justify-between gap-3"><Link href="/" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-[var(--muted-foreground)] hover:bg-[var(--secondary)]">Back</Link><nav aria-label="Day navigation" className="flex items-center gap-1"><Link href={`/day/${previousDay(detail.dateKey)}`} aria-label="Previous day" className="inline-flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[var(--secondary)]">‹</Link><Link href={`/day/${nextDay(detail.dateKey)}`} aria-label="Next day" className="inline-flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[var(--secondary)]">›</Link></nav></div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-[#6c8777]">Selected date{detail.dateKey === detail.todayKey && ' · Today'}</p><h1 className="mt-1 text-2xl font-semibold text-[var(--card-foreground)] sm:text-3xl">{formatCalendarDateKey(detail.dateKey, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h1></div>{detail.dateKey !== detail.todayKey && <Link href={`/day/${detail.todayKey}`} className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#477760] hover:bg-[var(--secondary)]">Jump to today</Link>}</div>
    </header>
    <Card padding="lg" className="mb-6 bg-[#fbf6ed] dark:bg-[#273127]"><p className="text-sm font-medium text-[#6c8777]">Daily progress</p><div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2"><p className="text-3xl font-semibold text-[var(--card-foreground)]">{progress.completed} / {progress.scheduled}</p><p className="text-xl font-semibold text-[#477760] dark:text-[#b8d8c1]">{percentage}</p><p className="text-sm text-[var(--muted-foreground)]">{status}</p></div></Card>
    <Card padding="lg" className="mb-6"><TodayHabitList habits={detail.habits} completions={completions} dateKey={detail.dateKey} timeZone={detail.timeZone} userId={userId} heading={`Applicable habits (${progress.habitsScheduled})`} onUpdate={(completion) => completion && setCompletions((items) => [...items.filter((item) => item.id !== completion.id && !(item.habit_id === completion.habit_id && item.completed_date === completion.completed_date)), completion])} /></Card>
    <Card padding="lg" className="mb-6"><DayTaskList initialTasks={assignedTasks} date={detail.dateKey} onTasksChange={setAssignedTasks} /></Card>
    <Card padding="lg" className="mb-6"><SectionHeading eyebrow="From earlier days" title={`Carryover tasks (${detail.carryoverTasks.length})`} />{detail.carryoverTasks.length ? <div className="mt-4 space-y-3">{detail.carryoverTasks.map((task) => <article key={task.id} className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/50 p-3"><p className="font-medium">{task.name}</p><p className="mt-1 text-sm text-[var(--muted-foreground)]">Assigned {formatCalendarDateKey(task.task_date, { day: 'numeric', month: 'short', year: 'numeric' })} · {daysLate(task.task_date, detail.dateKey)} day{daysLate(task.task_date, detail.dateKey) === 1 ? '' : 's'} late · excluded from today’s progress</p></article>)}</div> : <p className="mt-3 text-sm text-[var(--muted-foreground)]">Nothing unfinished is carrying into this date.</p>}</Card>
    <Card padding="lg" className="mb-6"><SectionHeading eyebrow="Scheduled" title="Reminders" />{detail.overdueReminders.length > 0 && <ReminderGroup title="Overdue" items={detail.overdueReminders} />}{detail.reminders.length > 0 ? <ReminderGroup title="This day" items={detail.reminders} /> : detail.overdueReminders.length === 0 && <p className="mt-3 text-sm text-[var(--muted-foreground)]">No reminders scheduled.</p>}</Card>
    <Card padding="lg"><SectionHeading eyebrow="Journal" title={detail.journalLocked ? 'Private entry' : detail.journalEntry?.content_markdown ? 'A note from this day' : 'Nothing written yet'} />{detail.journalLocked ? <p className="mt-3 text-sm text-[var(--muted-foreground)]">Unlock Private to view this entry.</p> : detail.journalEntry?.content_markdown ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--muted-foreground)]">{detail.journalEntry.content_markdown}</p> : <p className="mt-3 text-sm text-[var(--muted-foreground)]">Capture what happened while it is still fresh.</p>}<Link href={`/journal/${detail.dateKey}`} className="mt-4 inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#477760] hover:bg-[var(--secondary)]">{detail.journalEntry ? 'Open entry' : 'Write entry'}</Link></Card>
  </div>;
}

function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) { return <div><p className="text-sm font-medium text-[#806d49] dark:text-[#d9c48b]">{eyebrow}</p><h2 className="mt-1 text-xl font-semibold text-[var(--card-foreground)]">{title}</h2></div>; }
function ReminderGroup({ title, items }: { title: string; items: DayDetailData['reminders'] }) { return <div className="mt-4"><p className="text-sm font-semibold">{title}</p><div className="mt-2 space-y-2">{items.map((note) => <Link key={note.id} href="/notes" className="block rounded-xl bg-[var(--secondary)] p-3 text-sm"><span className="font-medium">{note.title}</span></Link>)}</div></div>; }
function previousDay(dateKey: string) { return addCalendarDays(dateKey, -1); }
function nextDay(dateKey: string) { return addCalendarDays(dateKey, 1); }
function daysLate(start: string, end: string) { return calendarDaysBetween(start, end); }
