import { redirect } from 'next/navigation';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import {
  calculateOverallStats,
  calculateWeeklyStats,
  getTopHabits,
  getHabitsNeedingAttention,
  getCompletionTimeInsights,
} from '@/lib/stats';
import { addCalendarDays, dateKeyFromDate } from '@/lib/calendar-date';
import type { Habit, HabitCompletion, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const profileResult = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const profile = profileResult.data as Pick<Profile, 'timezone'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const endDate = new Date();
  const endDateStr = dateKeyFromDate(endDate, timeZone);
  const startDateStr = addCalendarDays(endDateStr, -30);
  const [habitsResult, completionsResult] = await Promise.all([
    supabase
      .from('habits')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('name'),
    supabase
      .from('habit_completions')
      .select(
        `
        *,
        habits!inner (
          user_id
        )
      `
      )
      .eq('habits.user_id', userId)
      .gte('completed_date', startDateStr)
      .lte('completed_date', endDateStr),
  ]);

  const habits = (habitsResult.data ?? []) as Habit[];
  const completions = (completionsResult.data ?? []) as HabitCompletion[];
  const overallStats = calculateOverallStats(
    habits,
    completions,
    startDateStr,
    endDateStr,
    timeZone
  );
  const weeklyStats = calculateWeeklyStats(habits, completions, endDateStr, timeZone);
  const topHabits = getTopHabits(habits, completions, startDateStr, endDateStr, timeZone, 5);
  const needsAttention = getHabitsNeedingAttention(
    habits,
    completions,
    startDateStr,
    endDateStr,
    timeZone,
    5
  );
  const completionTimes = getCompletionTimeInsights(
    habits,
    completions,
    5,
    profile?.timezone ?? 'UTC'
  );

  return (
    <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8">
        <p className="text-sm font-medium text-[var(--accent)]">Look back gently</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
          Statistics
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Notice the rhythm, not just the result.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="Active habits"
          value={overallStats.activeHabits}
        />
        <StatCard
          label="Overall rate"
          value={`${overallStats.overallCompletionRate}%`}
        />
        <StatCard
          label="Perfect days"
          value={overallStats.currentOverallStreak}
          detail="day streak"
        />
        <StatCard
          label="Completions"
          value={`${overallStats.totalCompletions}/30d`}
        />
      </div>

      <div className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
        <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-5">
          This Week
        </h2>
        <div className="grid grid-cols-7 gap-2">
          {weeklyStats.dailyBreakdown.map((day) => (
            <div key={day.date} className="text-center">
              <div className="mb-2 text-xs text-[var(--muted-foreground)]">
                {format(new Date(day.date), 'EEE')}
              </div>
              <div
                className={`w-10 h-10 mx-auto rounded-lg flex items-center justify-center text-sm font-medium ${
                  day.scheduled === 0
                    ? 'bg-[#ece8de] text-[#8b968d] dark:bg-[#39443b] dark:text-[#aab8ad]'
                    : day.completionRate === 100
                      ? 'bg-[#6c9a7d] text-white'
                      : day.completionRate >= 65
                        ? 'bg-[#e7bf76] text-[#5e4a1e]'
                        : 'bg-[#c96862] text-white dark:bg-[#9f4f4b] dark:text-[#fff7f5]'
                }`}
              >
                {day.scheduled > 0 ? `${day.completionRate}%` : '-'}
              </div>
              <div className="mt-1 text-xs text-[var(--muted-foreground)]">
                {day.completed}/{day.scheduled}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 flex justify-between border-t border-[var(--border)] pt-4 text-sm">
          <span className="text-[var(--muted-foreground)]">Week total</span>
          <span className="font-semibold text-[var(--card-foreground)]">
            {weeklyStats.totalCompleted}/{weeklyStats.totalScheduled} (
            {weeklyStats.completionRate}%)
          </span>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8 mb-8">
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
          <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-4">
            Top Performers
          </h2>
          {topHabits.length === 0 ? (
            <p className="py-4 text-center text-[var(--muted-foreground)]">
              No data yet
            </p>
          ) : (
            <div className="space-y-3">
              {topHabits.map((habit, index) => (
                <Link
                  key={habit.habitId}
                  href={`/habits/${habit.habitId}`}
                  className="-mx-2 flex min-h-11 items-center justify-between rounded-xl px-2 py-2 transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        index === 0
                          ? 'bg-[#6c9a7d] text-white'
                          : 'bg-[var(--secondary)] text-[var(--muted-foreground)]'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className="text-[var(--card-foreground)]">
                      {habit.habitName}
                    </span>
                  </div>
                  <span className="font-semibold text-[#477760] dark:text-[#b8d8c1]">
                    {habit.completionRate}%
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
          <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-4">
            Needs Attention
          </h2>
          {needsAttention.length === 0 ? (
            <p className="py-4 text-center text-[var(--muted-foreground)]">
              No data yet
            </p>
          ) : (
            <div className="space-y-3">
              {needsAttention.map((habit) => (
                <Link
                  key={habit.habitId}
                  href={`/habits/${habit.habitId}`}
                  className="-mx-2 flex min-h-11 items-center justify-between rounded-xl px-2 py-2 transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                >
                  <span className="text-[var(--card-foreground)]">
                    {habit.habitName}
                  </span>
                  <span
                    className={`font-medium ${
                      habit.completionRate < 30
                        ? 'text-[var(--danger)]'
                        : habit.completionRate < 60
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--muted-foreground)]'
                    }`}
                  >
                    {habit.completionRate}%
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {completionTimes.length > 0 && (
        <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6">
          <div className="mb-5"><p className="text-sm font-medium text-[var(--accent)]">Completion rhythm</p><h2 className="mt-1 text-xl font-semibold text-[var(--card-foreground)]">When habits get done</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--muted-foreground)]">Median completion time from the last 30 days, shown after at least three completions. Clock-time habits use the time you entered; other habits use when you marked them complete.</p></div>
          <div className="divide-y divide-[var(--border)]">
            {completionTimes.map((insight) => (
              <Link key={insight.habitId} prefetch={false} href={`/habits/${insight.habitId}`} className="grid min-h-20 grid-cols-1 items-center gap-2 rounded-xl px-2 py-4 transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--card-foreground)]">{insight.habitName}</p>
                  <p className="mt-1 text-sm leading-5 text-[var(--muted-foreground)]">Last completed {format(parseISO(insight.lastCompletedDate), 'MMM d')} at {formatClockTime(insight.lastCompletedMinutes)}</p>
                  <p className="mt-0.5 text-xs leading-5 text-[var(--muted-foreground)]">{insight.samples} {insight.samples === 1 ? 'completion' : 'completions'} · earliest {formatClockTime(insight.earliestMinutes)} · latest {formatClockTime(insight.latestMinutes)}</p>
                  {insight.targetMinutes !== undefined && <p className="mt-1 text-xs font-medium text-[var(--accent)]">Target {formatClockTime(insight.targetMinutes)} · {insight.onTimeRate}% on time</p>}
                </div>
                <div className="sm:text-right">
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">{insight.samples >= 3 ? 'Median time' : 'More data needed'}</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[var(--card-foreground)]">{insight.samples >= 3 ? formatClockTime(insight.medianMinutes) : '3 needed'}</p>
                  {insight.samples >= 3 && insight.medianDeltaMinutes !== undefined && <p className="mt-1 text-xs text-[var(--muted-foreground)]">{formatTargetDelta(insight.medianDeltaMinutes)}</p>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {(overallStats.bestDay || overallStats.worstDay) && (
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
          <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-4">
            Last 30 Days Highlights
          </h2>
          <div className="grid md:grid-cols-2 gap-4">
            {overallStats.bestDay && (
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--success-soft)] p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--success)]">
                  <TrophyIcon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-sm text-[var(--muted-foreground)]">
                    Best Day
                  </div>
                  <div className="font-medium text-[var(--card-foreground)]">
                    {format(new Date(overallStats.bestDay.date), 'MMM d')} -{' '}
                    {overallStats.bestDay.rate}%
                  </div>
                </div>
              </div>
            )}
            {overallStats.worstDay && (
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--danger-soft)] p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--danger)]">
                  <AlertIcon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-sm text-[var(--muted-foreground)]">
                    Needs Improvement
                  </div>
                  <div className="font-medium text-[var(--card-foreground)]">
                    {format(new Date(overallStats.worstDay.date), 'MMM d')} -{' '}
                    {overallStats.worstDay.rate}%
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function formatClockTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour = hours % 12 || 12;
  return `${hour}:${String(mins).padStart(2, '0')} ${suffix}`;
}

function formatTargetDelta(minutes: number) {
  if (minutes === 0) return 'Right on target';
  return `${Math.abs(minutes)} min ${minutes < 0 ? 'before' : 'after'} target`;
}

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | string;
  detail?: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="mb-1 text-sm text-[var(--muted-foreground)]">
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-semibold tracking-tight text-[var(--success)]">{value}</span>
        {detail && (
          <span className="text-sm text-[var(--muted-foreground)]">
            {detail}
          </span>
        )}
      </div>
    </div>
  );
}

function TrophyIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"
      />
    </svg>
  );
}

function AlertIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
      />
    </svg>
  );
}
