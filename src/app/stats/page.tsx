import { redirect } from 'next/navigation';
import Link from 'next/link';
import { subDays, format } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import {
  calculateOverallStats,
  calculateWeeklyStats,
  getTopHabits,
  getHabitsNeedingAttention,
  getCompletionTimeInsights,
} from '@/lib/stats';
import type { Habit, HabitCompletion, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const endDate = new Date();
  const startDate = subDays(endDate, 30);

  const startDateStr = startDate.toISOString().split('T')[0];
  const endDateStr = endDate.toISOString().split('T')[0];
  const [habitsResult, completionsResult, profileResult] = await Promise.all([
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
    supabase
      .from('profiles')
      .select('timezone')
      .eq('id', userId)
      .maybeSingle(),
  ]);

  const habits = (habitsResult.data ?? []) as Habit[];
  const completions = (completionsResult.data ?? []) as HabitCompletion[];
  const profile = profileResult.data as Pick<Profile, 'timezone'> | null;

  const overallStats = calculateOverallStats(
    habits,
    completions,
    startDate,
    endDate
  );
  const weeklyStats = calculateWeeklyStats(habits, completions, endDate);
  const topHabits = getTopHabits(habits, completions, startDate, endDate, 5);
  const needsAttention = getHabitsNeedingAttention(
    habits,
    completions,
    startDate,
    endDate,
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
        <p className="text-sm font-medium text-[#6c8777]">Look back gently</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
          Statistics
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Notice the rhythm, not just the result.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="Active Habits"
          value={overallStats.activeHabits}
          color="text-blue-600 dark:text-blue-400"
        />
        <StatCard
          label="Overall Rate"
          value={overallStats.overallCompletionRate}
          unit="%"
          color="text-green-600 dark:text-green-400"
        />
        <StatCard
          label="Perfect Days"
          value={overallStats.currentOverallStreak}
          unit="streak"
          color="text-purple-600 dark:text-purple-400"
        />
        <StatCard
          label="Completions"
          value={overallStats.totalCompletions}
          unit="30d"
          color="text-orange-600 dark:text-orange-400"
        />
      </div>

      <div className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
        <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-5">
          This Week
        </h2>
        <div className="grid grid-cols-7 gap-2">
          {weeklyStats.dailyBreakdown.map((day) => (
            <div key={day.date} className="text-center">
              <div className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                {format(new Date(day.date), 'EEE')}
              </div>
              <div
                className={`w-10 h-10 mx-auto rounded-lg flex items-center justify-center text-sm font-medium ${
                  day.scheduled === 0
                    ? 'bg-[#ece8de] text-[#8b968d] dark:bg-[#39443b] dark:text-[#aab8ad]'
                    : day.completionRate === 100
                      ? 'bg-[#6c9a7d] text-white'
                      : day.completionRate >= 50
                        ? 'bg-[#e7bf76] text-[#5e4a1e]'
                        : 'bg-[#e7dfd5] text-[#766b62] dark:bg-[#4a443e] dark:text-[#eadfd3]'
                }`}
              >
                {day.scheduled > 0 ? `${day.completionRate}%` : '-'}
              </div>
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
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
            <p className="text-gray-500 dark:text-gray-400 text-center py-4">
              No data yet
            </p>
          ) : (
            <div className="space-y-3">
              {topHabits.map((habit, index) => (
                <Link
                  key={habit.habitId}
                  href={`/habits/${habit.habitId}`}
                  className="flex items-center justify-between py-2 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-lg px-2 -mx-2 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        index === 0
                          ? 'bg-yellow-400 text-yellow-900'
                          : index === 1
                            ? 'bg-gray-300 text-gray-700'
                            : index === 2
                              ? 'bg-orange-400 text-orange-900'
                              : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className="text-gray-700 dark:text-gray-300">
                      {habit.habitName}
                    </span>
                  </div>
                  <span className="text-green-600 dark:text-green-400 font-medium">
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
            <p className="text-gray-500 dark:text-gray-400 text-center py-4">
              No data yet
            </p>
          ) : (
            <div className="space-y-3">
              {needsAttention.map((habit) => (
                <Link
                  key={habit.habitId}
                  href={`/habits/${habit.habitId}`}
                  className="flex items-center justify-between py-2 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-lg px-2 -mx-2 transition-colors"
                >
                  <span className="text-gray-700 dark:text-gray-300">
                    {habit.habitName}
                  </span>
                  <span
                    className={`font-medium ${
                      habit.completionRate < 30
                        ? 'text-red-600 dark:text-red-400'
                        : habit.completionRate < 60
                          ? 'text-yellow-600 dark:text-yellow-400'
                          : 'text-gray-600 dark:text-gray-400'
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
          <div className="mb-5"><p className="text-sm font-medium text-[#6c8777]">Completion rhythm</p><h2 className="mt-1 text-xl font-semibold text-[var(--card-foreground)]">When habits get done</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Based on the time each habit reached completion in the last 30 days.</p></div>
          <div className="divide-y divide-[var(--border)]">{completionTimes.map((insight) => <Link key={insight.habitId} prefetch={false} href={`/habits/${insight.habitId}`} className="grid min-h-20 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3 transition-colors hover:text-[#356859] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><div className="min-w-0"><p className="truncate font-medium text-[var(--card-foreground)]">{insight.habitName}</p><p className="mt-1 text-sm text-[var(--muted-foreground)]">{insight.samples} {insight.samples === 1 ? 'completion' : 'completions'} · earliest {formatClockTime(insight.earliestMinutes)} · latest {formatClockTime(insight.latestMinutes)}</p></div><div className="text-right"><p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">Typical time</p><p className="mt-1 font-mono text-lg font-semibold text-[#477760] dark:text-[#b8d8c1]">{formatClockTime(insight.averageMinutes)}</p></div></Link>)}</div>
        </section>
      )}

      {(overallStats.bestDay || overallStats.worstDay) && (
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)]">
          <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-4">
            Last 30 Days Highlights
          </h2>
          <div className="grid md:grid-cols-2 gap-4">
            {overallStats.bestDay && (
              <div className="flex items-center gap-3 p-3 bg-green-50 dark:bg-green-900/20 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center">
                  <TrophyIcon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-sm text-gray-600 dark:text-gray-400">
                    Best Day
                  </div>
                  <div className="font-medium text-gray-900 dark:text-white">
                    {format(new Date(overallStats.bestDay.date), 'MMM d')} -{' '}
                    {overallStats.bestDay.rate}%
                  </div>
                </div>
              </div>
            )}
            {overallStats.worstDay && (
              <div className="flex items-center gap-3 p-3 bg-red-50 dark:bg-red-900/20 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-red-500 flex items-center justify-center">
                  <AlertIcon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-sm text-gray-600 dark:text-gray-400">
                    Needs Improvement
                  </div>
                  <div className="font-medium text-gray-900 dark:text-white">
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

function StatCard({
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value: number;
  unit?: string;
  color: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="mb-1 text-sm text-[var(--muted-foreground)]">
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span className={`text-2xl font-bold ${color}`}>{value}</span>
        {unit && (
          <span className="text-sm text-[var(--muted-foreground)]">
            {unit}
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
