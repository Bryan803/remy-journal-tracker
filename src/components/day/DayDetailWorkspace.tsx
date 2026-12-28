'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { TodayHabitList } from '@/components/habits';
import { useHabitCompletionStore } from '@/components/habits/useHabitCompletionStore';
import { DayTaskList } from '@/components/day-tasks';
import { DayBreakControls } from './DayBreakControls';
import { Card, LateBadge, buttonClass } from '@/components/ui';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { calculateDailyProgress } from '@/lib/daily-progress';
import { addCalendarDays, dateKeyFromTimestamp, formatCalendarDateKey } from '@/lib/calendar-date';
import { breakAwareDaysLate } from '@/lib/breaks';
import type { DayDetailData } from '@/lib/day-detail';

export function DayDetailWorkspace({ detail, userId }: { detail: DayDetailData; userId: string }) {
  const { store: completionStore, completions } = useHabitCompletionStore(detail.completions);
  const doneHabits = detail.habits.filter((habit) => completions.some((entry) => entry.habit_id === habit.id && entry.completed_date === detail.dateKey && isHabitCompletionComplete(habit, entry)));
  const [retained, setRetained] = useState(() => ({ dateKey: detail.dateKey, habits: doneHabits }));
  const retainedHabits = retained.dateKey === detail.dateKey ? [...retained.habits, ...doneHabits.filter((habit) => !retained.habits.some((item) => item.id === habit.id))] : doneHabits;
  if (retained.dateKey !== detail.dateKey || retainedHabits.length !== retained.habits.length) setRetained({ dateKey: detail.dateKey, habits: retainedHabits });
  const listedHabits = [...detail.habits, ...retainedHabits.filter((habit) => !detail.habits.some((item) => item.id === habit.id))];
  const [assignedTasks, setAssignedTasks] = useState(detail.assignedTasks);
  const breakSet = useMemo(() => new Set(detail.breakDays ?? []), [detail.breakDays]);
  const progress = useMemo(() => calculateDailyProgress({ dateKey: detail.dateKey, timeZone: detail.timeZone, habits: detail.habits, completions, dayTasks: assignedTasks, breakDays: breakSet }), [assignedTasks, breakSet, completions, detail.dateKey, detail.habits, detail.timeZone]);
  const onBreak = breakSet.has(detail.dateKey);
  const percentage = progress.completionPercentage === null ? 'No applicable items' : `${progress.completionRate}%`;
  const status = progress.completionPercentage === null ? 'No items scheduled' : progress.completed === progress.scheduled ? 'Complete' : progress.completed === 0 ? 'Not started' : 'In progress';

  return <div className="mx-auto w-full max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
    <header className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/" className={buttonClass('ghost', 'sm')}><span aria-hidden="true">←</span> Back</Link><nav aria-label="Day navigation" className="flex items-center gap-1"><Link href={`/day/${previousDay(detail.dateKey)}`} aria-label="Previous day" className={buttonClass('ghost', 'icon')}>‹</Link><Link href={`/day/${nextDay(detail.dateKey)}`} aria-label="Next day" className={buttonClass('ghost', 'icon')}>›</Link></nav></div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold text-[var(--card-foreground)] sm:text-3xl">{formatCalendarDateKey(detail.dateKey, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h1><p className="mt-1 text-sm text-[var(--muted-foreground)]">{detail.dateKey === detail.todayKey ? 'Today' : 'Selected date'}</p></div>{detail.dateKey !== detail.todayKey && <Link href={`/day/${detail.todayKey}`} className={buttonClass('ghost', 'sm')}>Jump to today</Link>}</div>
    </header>
    <Card padding="lg" className="mb-6 bg-[var(--hero)] text-[var(--hero-foreground)]"><p className="text-sm font-medium text-[var(--hero-muted)]">Daily progress</p>{onBreak ? <div className="mt-3"><p className="text-3xl font-semibold">On break{progress.habitsCompleted > 0 ? ` · ${progress.habitsCompleted} done` : ''}</p><p className="mt-1 text-sm text-[var(--hero-muted)]">Nothing is due, but anything you do still counts.</p></div> : <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2"><p className="text-3xl font-semibold tabular-nums">{progress.completed} / {progress.scheduled}</p><p className="text-xl font-semibold tabular-nums text-[var(--hero-muted)]">{percentage}</p><p className="text-sm text-[var(--hero-muted)]">{status}</p></div>}<DayBreakControls dateKey={detail.dateKey} todayKey={detail.todayKey} breakRecord={detail.breakRecord ?? null} onBreak={onBreak} /></Card>
    <Card padding="lg" className="mb-6"><TodayHabitList plannedHabitIds={detail.plannedHabitIds} habits={listedHabits} completions={completions} dateKey={detail.dateKey} todayKey={detail.todayKey} timeZone={detail.timeZone} userId={userId} heading={onBreak ? 'Habits' : `Applicable habits (${listedHabits.length})`} lateHistory={detail.lateHistory} breakDays={detail.breakDays} completionStore={completionStore} /></Card>
    <Card padding="lg" className="mb-6"><DayTaskList initialTasks={assignedTasks} date={detail.dateKey} todayKey={detail.todayKey} onTasksChange={setAssignedTasks} /></Card>
    <Card padding="lg" className="mb-6">{detail.carryoverTasks.length ? <DayTaskList initialTasks={detail.carryoverTasks} date={detail.dateKey} todayKey={detail.todayKey} heading={`Carryover tasks (${detail.carryoverTasks.length})`} showAdd={false} showAssignment lateAsOf={detail.dateKey} breakDays={detail.breakDays} /> : <><SectionHeading title="Carryover tasks (0)" /><p className="mt-3 text-sm text-[var(--muted-foreground)]">Nothing unfinished is carrying into this date.</p></>}</Card>
    <Card padding="lg" className="mb-6"><SectionHeading title="Reminders" />{detail.overdueReminders.length > 0 && <ReminderGroup title="Overdue" items={detail.overdueReminders} lateAsOf={detail.dateKey} timeZone={detail.timeZone} breakDays={breakSet} />}{detail.reminders.length > 0 ? <ReminderGroup title="This day" items={detail.reminders} /> : detail.overdueReminders.length === 0 && <p className="mt-3 text-sm text-[var(--muted-foreground)]">No reminders scheduled.</p>}</Card>
    <Card padding="lg"><SectionHeading title={detail.journalLocked ? 'Private entry' : detail.journalEntry?.content_markdown ? 'A note from this day' : 'Nothing written yet'} />{detail.journalLocked ? <p className="mt-3 text-sm text-[var(--muted-foreground)]">Unlock Private to view this entry.</p> : detail.journalEntry?.content_markdown ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--muted-foreground)]">{detail.journalEntry.content_markdown}</p> : <p className="mt-3 text-sm text-[var(--muted-foreground)]">Capture what happened while it is still fresh.</p>}<Link href={`/journal/${detail.dateKey}`} className={`mt-4 ${buttonClass('ghost', 'sm')}`}>{detail.journalEntry ? 'Open entry' : 'Write entry'}</Link></Card>
  </div>;
}

function SectionHeading({ title }: { title: string }) { return <h2 className="text-xl font-semibold text-[var(--card-foreground)]">{title}</h2>; }
function ReminderGroup({ title, items, lateAsOf, timeZone, breakDays }: { title: string; items: DayDetailData['reminders']; lateAsOf?: string; timeZone?: string; breakDays?: ReadonlySet<string> }) { return <div className="mt-4"><p className="text-sm font-semibold">{title}</p><div className="mt-2 space-y-2">{items.map((note) => <Link key={note.id} href="/notes" className="block rounded-xl bg-[var(--secondary)] p-3 text-sm"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 font-medium">{note.title}</span>{lateAsOf && timeZone && note.reminder_at && <LateBadge days={breakAwareDaysLate(dateKeyFromTimestamp(note.reminder_at, timeZone), lateAsOf, breakDays)} className="shrink-0" />}</span></Link>)}</div></div>; }
function previousDay(dateKey: string) { return addCalendarDays(dateKey, -1); }
function nextDay(dateKey: string) { return addCalendarDays(dateKey, 1); }
