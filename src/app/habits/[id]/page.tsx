import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getHabitById } from '@/actions/habits';
import { calculateHabitStats } from '@/lib/stats';
import { addCalendarDays, dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { getWeeklyQuotaProgress } from '@/lib/habits/scheduling';
import { ArchiveHabitButton, HabitTodayProgress } from '@/components/habits';
import { buttonClass } from '@/components/ui';
import type { Habit, HabitCompletion, Category, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

interface HabitWithDetails extends Habit {
  categories: Category | null;
  habit_completions: HabitCompletion[];
}

export default async function HabitDetailPage({ params }: PageProps) {
  const { id } = await params;

  const [supabase, { data: claims }] = await Promise.all([createClient(), getCurrentUserClaims()]);
  const userId = claims?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const [{ data: habit, error }, { data: profileData }, privacyUnlocked] = await Promise.all([
    getHabitById(id),
    getCurrentProfile(),
    isPrivacyUnlocked(),
  ]);

  if (error || !habit) {
    notFound();
  }

  const habitData = habit as HabitWithDetails;
  if (habitData.is_private && !privacyUnlocked) {
    redirect('/private');
  }
  const completions = habitData.habit_completions || [];

  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  // shortcut: an archived habit's numbers stop at its last change, normally the archiving; store an archive date if edits after it matter.
  const endDate = habitData.is_active ? new Date() : new Date(habitData.updated_at);
  const endDateKey = dateKeyFromDate(endDate, timeZone);
  const startDateKey = addCalendarDays(endDateKey, -30);
  // Its statistics cover the same days: later ones would only count as missed.
  const statsRange = habitData.is_active ? '' : `&range=custom&start=${startDateKey}&end=${endDateKey}`;

  // Breaks through the end of this week: the quota counts the week's remaining non-break days.
  const breaks = await loadUserBreaks(supabase, userId, breakLookbackStart(endDateKey), addCalendarDays(endDateKey, 6));
  const stats = calculateHabitStats(habitData, completions, startDateKey, endDateKey, timeZone, breaks.days);
  const weeklyQuota = habitData.is_active ? getWeeklyQuotaProgress(habitData, completions, endDateKey, timeZone, breaks.days) : null;

  const todayCompletion =
    completions.find(
      (completion) => completion.completed_date === endDateKey
    ) ?? null;

  return (
    <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/habits"
          className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <ChevronLeftIcon className="w-5 h-5" />
          Back
        </Link>
      </div>

      <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-7">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {habitData.categories && (
            <span
              className="rounded-full px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: `${habitData.categories.color}20`,
                color: habitData.categories.color,
              }}
            >
              {habitData.categories.name}
            </span>
          )}
          <span className="rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-semibold text-[var(--muted-foreground)]">
            {getHabitTypeLabel(habitData.type)}
          </span>
          {!habitData.is_active && (
            <span className="rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-semibold text-[var(--muted-foreground)]">
              Archived
            </span>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold text-[var(--card-foreground)]">
              {habitData.name}
            </h1>
            {habitData.description && (
              <p className="mt-2 max-w-2xl leading-6 text-[var(--muted-foreground)]">
                {habitData.description}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <Link href={`/habits/${habitData.id}/edit`} className={buttonClass('secondary', 'md')}>
              Edit habit
            </Link>
            <ArchiveHabitButton habitId={habitData.id} habitName={habitData.name} archived={!habitData.is_active} />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="Current streak"
          value={`${stats.currentStreak}${habitData.schedule_type === 'times_per_week' ? 'w' : 'd'}`}
        />
        <StatCard
          label="Longest streak"
          value={`${stats.longestStreak}${habitData.schedule_type === 'times_per_week' ? 'w' : 'd'}`}
        />
        <StatCard
          label="Completion rate"
          value={`${stats.completionRate}%`}
        />
        <StatCard
          label="Completions"
          value={`${stats.totalCompleted}/30d`}
          detail={`${stats.totalCompleted}/${stats.totalScheduled} scheduled`}
        />
      </div>

      {weeklyQuota && <section className="mb-8 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4"><p className="text-sm text-[var(--muted-foreground)]">Weekly quota · Monday–Sunday</p><p className="mt-1 text-xl font-semibold tabular-nums">{weeklyQuota.isBreakWeek ? 'On break this week' : `${weeklyQuota.completed}/${weeklyQuota.target} this week`}</p></section>}
      {habitData.type === 'tracker' && habitData.tracker_mode === 'number' ? <section className="mb-8 grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:grid-cols-5"><StatCard label="Logged days" value={stats.loggedDays ?? 0} /><StatCard label="Latest" value={formatTrackedValue(stats.latestValue, habitData.target_unit)} /><StatCard label="Average" value={formatTrackedValue(stats.averageValue, habitData.target_unit)} /><StatCard label="Minimum" value={formatTrackedValue(stats.minimumValue, habitData.target_unit)} /><StatCard label="Maximum" value={formatTrackedValue(stats.maximumValue, habitData.target_unit)} /></section> : habitData.type === 'tracker' && <section className="mb-8 grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:grid-cols-4"><StatCard label="Logged days" value={stats.loggedDays ?? 0} /><StatCard label={habitData.tracker_positive_label || 'Yes'} value={stats.positiveResponses ?? 0} /><StatCard label={habitData.tracker_negative_label || 'No'} value={stats.negativeResponses ?? 0} /><StatCard label="Positive rate" value={stats.positiveResponseRate === null ? '—' : `${stats.positiveResponseRate}%`} /></section>}

      {habitData.is_active && <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6">
        <h2 className="text-xl font-semibold text-[var(--card-foreground)]">
          Today&apos;s Progress
        </h2>
        <HabitTodayProgress
          habit={habitData}
          completion={todayCompletion}
          dateKey={endDateKey}
          userId={userId}
        />
      </section>}

      {(habitData.target_value || habitData.target_time) && (
        <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6">
          <h2 className="text-xl font-semibold text-[var(--card-foreground)]">
            Target
          </h2>
          {habitData.target_time ? (
            <p className="mt-3 text-3xl font-semibold tabular-nums text-[var(--card-foreground)]">
              {habitData.target_time.slice(0, 5)}
            </p>
          ) : (
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-[var(--card-foreground)]">
              {habitData.target_value}
            </span>
            <span className="text-[var(--muted-foreground)]">
              {habitData.target_unit || 'units'}
            </span>
          </div>
          )}
          {stats.averageValue !== undefined && (
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Average: {stats.averageValue} {habitData.target_unit || 'units'}
            </p>
          )}
        </section>
      )}

      <section className="mb-8 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6">
        <h2 className="text-xl font-semibold text-[var(--card-foreground)]">
          Schedule
        </h2>
        <p className="mt-3 text-[var(--muted-foreground)]">
          {getScheduleDescription(habitData)}
        </p>
      </section>

      <section className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_12px_32px_rgb(48_61_52_/_0.06)] sm:p-6">
        <h2 className="text-xl font-semibold text-[var(--card-foreground)]">Full statistics and entries</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Review this habit&apos;s trends, saved values, completion times, and entry notes in one place.</p>
        <Link href={`/stats?scope=habit:${habitData.id}${statsRange}`} className={`mt-4 ${buttonClass('primary', 'md')}`}>View habit statistics</Link>
      </section>
    </div>
  );
}

function formatTrackedValue(value: number | undefined, unit: string | null): string {
  return value === undefined ? '—' : `${value}${unit ? ` ${unit}` : ''}`;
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
    <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="mb-1 text-sm text-[var(--muted-foreground)]">
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-semibold tracking-tight text-[var(--primary-text)]">{value}</span>
        {detail && <span className="text-xs text-[var(--muted-foreground)]">{detail}</span>}
      </div>
    </div>
  );
}

function getHabitTypeLabel(type: string): string {
  switch (type) {
    case 'yes_no':
      return 'Yes/No';
    case 'tracker':
      return 'Tracker';
    case 'count':
      return 'Counter';
    case 'timed':
      return 'Timer';
    case 'time':
      return 'Time';
    case 'input':
      return 'Input';
    default:
      return type;
  }
}

function getScheduleDescription(habit: Habit): string {
  switch (habit.schedule_type) {
    case 'daily':
      return 'Every day';
    case 'specific_days': {
      const days = (habit.schedule_config as { days?: number[] })?.days || [];
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days.map((d) => dayNames[d]).join(', ');
    }
    case 'times_per_week': {
      const times = (habit.schedule_config as { times?: number })?.times || 1;
      return `${times} time${times > 1 ? 's' : ''} per week`;
    }
    case 'every_x_days': {
      const interval =
        (habit.schedule_config as { interval?: number })?.interval || 1;
      return `Every ${interval} day${interval > 1 ? 's' : ''}`;
    }
    default:
      return 'Custom schedule';
  }
}

function ChevronLeftIcon({ className }: { className?: string }) {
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
        d="M15 19l-7-7 7-7"
      />
    </svg>
  );
}
