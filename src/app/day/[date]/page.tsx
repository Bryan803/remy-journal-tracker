import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getHabits } from '@/actions/habits';
import { getCompletionsForDateKeyRange } from '@/lib/habits/completions';
import { getJournalEntry } from '@/actions/journal';
import { getHabitsDueOnDate } from '@/lib/habits/scheduling';
import { calculateDailyProgress } from '@/lib/daily-progress';
import { addCalendarDays, assertDateKey, dateKeyFromDate } from '@/lib/calendar-date';
import { TodayHabitList } from '@/components/habits';
import { Card } from '@/components/ui';
import type { Habit, HabitCompletion, JournalEntry, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

interface PageProps { params: Promise<{ date: string }> }

export default async function DayViewPage({ params }: PageProps) {
  const { date } = await params;
  try { assertDateKey(date); } catch { notFound(); }
  const displayDate = new Date(`${date}T12:00:00.000Z`);

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const [habitsResult, completionsResult, journalResult, profileResult] = await Promise.all([
    getHabits(), getCompletionsForDateKeyRange(userId, date, date), getJournalEntry(userId, date),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const habits = (habitsResult.data || []) as Habit[];
  const completions = (completionsResult.data || []) as HabitCompletion[];
  const journalEntry = journalResult.data as JournalEntry | null;
  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const scheduledHabits = getHabitsDueOnDate(habits, date, timeZone);
  const progress = calculateDailyProgress({ dateKey: date, timeZone, habits, completions });
  const completedCount = progress.habitsCompleted;
  const completionRate = progress.habitsScheduled ? Math.round((completedCount / progress.habitsScheduled) * 100) : 0;
  const prevDate = addCalendarDays(date, -1);
  const nextDate = addCalendarDays(date, 1);
  const today = dateKeyFromDate(new Date(), timeZone);
  const isToday = date === today;
  const isFuture = date > today;

  return <div className="mx-auto w-full max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
    <div className="mb-7 flex items-center justify-between gap-3"><Link href="/" className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><ChevronLeftIcon className="h-5 w-5" />Back</Link><nav aria-label="Day navigation" className="flex items-center gap-1"><Link href={`/day/${prevDate}`} aria-label="Previous day" className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><ChevronLeftIcon className="h-5 w-5" /></Link><span className="min-w-24 px-2 text-center text-sm font-semibold text-[var(--card-foreground)]">{formatDateKey(date, { month: 'short', day: 'numeric' })}</span>{!isFuture && <Link href={`/day/${nextDate}`} aria-label="Next day" className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><ChevronRightIcon className="h-5 w-5" /></Link>}</nav></div>
    <div className="mb-6"><p className="text-sm font-medium text-[#6c8777]">{isToday ? 'Today' : 'Daily review'}</p><h1 className="mt-1 text-2xl font-semibold text-[var(--card-foreground)] sm:text-3xl">{formatDateKey(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h1>{!isToday && <Link href={`/day/${today}`} className="mt-2 inline-flex text-sm font-semibold text-[#477760] transition-colors hover:text-[#294f43] dark:text-[#9bc7b4] dark:hover:text-[#d6ecdf]">Jump to today</Link>}</div>
    <Card padding="lg" className="mb-6 bg-[#fbf6ed] dark:bg-[#273127]"><p className="text-sm font-medium text-[#6c8777] dark:text-[#a8c9b5]">Daily summary</p><div className="mt-4 grid grid-cols-3 divide-x divide-[var(--border)]"><Metric value={scheduledHabits.length} label="Habits" /><Metric value={completedCount} label="Completed" accent="text-[#4f8a65] dark:text-[#9bc7a9]" /><Metric value={`${completionRate}%`} label="Completion" accent="text-[#477760] dark:text-[#b8d8c1]" /></div></Card>
    <Card padding="lg" className="mb-6"><TodayHabitList habits={habits} completions={completions} date={displayDate} dateKey={date} timeZone={timeZone} userId={userId} heading={`Habits (${scheduledHabits.length})`} /></Card>
    <Card padding="lg"><div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium text-[#806d49] dark:text-[#d9c48b]">Journal</p><h2 className="mt-1 text-xl font-semibold text-[var(--card-foreground)]">{journalEntry?.content_markdown ? 'A note from this day' : 'Nothing written yet'}</h2></div><Link href={`/journal/${date}`} className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#477760] transition-colors hover:bg-[var(--secondary)] hover:text-[#294f43] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{journalEntry ? 'Edit entry' : 'Write entry'}</Link></div>{journalEntry?.content_markdown ? <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[var(--muted-foreground)]">{journalEntry.content_markdown}</p> : <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">Capture what happened while it is still fresh.</p>}</Card>
  </div>;
}

function Metric({ value, label, accent = 'text-[var(--card-foreground)]' }: { value: string | number; label: string; accent?: string }) { return <div className="px-3 text-center first:pl-0 last:pr-0"><p className={`text-2xl font-semibold sm:text-3xl ${accent}`}>{value}</p><p className="mt-1 text-xs text-[var(--muted-foreground)] sm:text-sm">{label}</p></div>; }
function formatDateKey(dateKey: string, options: Intl.DateTimeFormatOptions) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(`${dateKey}T00:00:00.000Z`)); }
function ChevronLeftIcon({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m15 19-7-7 7-7" /></svg>; }
function ChevronRightIcon({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m9 5 7 7-7 7" /></svg>; }
