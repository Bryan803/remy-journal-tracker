import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { format, subDays } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { getHabitById } from '@/actions/habits';
import { calculateHabitStats } from '@/lib/stats';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { DeleteHabitButton, HabitTodayProgress } from '@/components/habits';
import type { Habit, HabitCompletion, Category } from '@/types/database';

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

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const { data: habit, error } = await getHabitById(id);

  if (error || !habit) {
    notFound();
  }

  const habitData = habit as HabitWithDetails;
  if (habitData.is_private && !(await isPrivacyUnlocked())) {
    redirect('/private');
  }
  const completions = habitData.habit_completions || [];

  const endDate = new Date();
  const startDate = subDays(endDate, 30);

  const stats = calculateHabitStats(habitData, completions, startDate, endDate);

  const last30DaysCompletions = completions
    .filter((c) => c.completed)
    .sort((a, b) => b.completed_date.localeCompare(a.completed_date))
    .slice(0, 30);
  const todayCompletion =
    completions.find(
      (completion) => completion.completed_date === format(endDate, 'yyyy-MM-dd')
    ) ?? null;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/habits"
          className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
        >
          <ChevronLeftIcon className="w-5 h-5" />
          Back
        </Link>
      </div>

      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          {habitData.categories && (
            <span
              className="px-2 py-1 text-xs font-medium rounded"
              style={{
                backgroundColor: `${habitData.categories.color}20`,
                color: habitData.categories.color,
              }}
            >
              {habitData.categories.name}
            </span>
          )}
          <span className="px-2 py-1 text-xs font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded">
            {getHabitTypeLabel(habitData.type)}
          </span>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          {habitData.name}
        </h1>
        {habitData.description && (
          <p className="mt-2 text-gray-600 dark:text-gray-400">
            {habitData.description}
          </p>
        )}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Link
            href={`/habits/${habitData.id}/edit`}
            className="min-h-11 px-3 py-2 text-center rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800 transition-colors"
          >
            Edit habit
          </Link>
          <DeleteHabitButton habitId={habitData.id} habitName={habitData.name} />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="Current Streak"
          value={stats.currentStreak}
          unit="days"
          color="text-green-600 dark:text-green-400"
        />
        <StatCard
          label="Longest Streak"
          value={stats.longestStreak}
          unit="days"
          color="text-blue-600 dark:text-blue-400"
        />
        <StatCard
          label="Completion Rate"
          value={stats.completionRate}
          unit="%"
          color="text-purple-600 dark:text-purple-400"
        />
        <StatCard
          label="Completed"
          value={stats.totalCompleted}
          unit={`/ ${stats.totalScheduled}`}
          color="text-orange-600 dark:text-orange-400"
        />
      </div>

      <section className="bg-white dark:bg-gray-800 rounded-xl p-4 sm:p-6 shadow-sm border border-gray-200 dark:border-gray-700 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Today&apos;s Progress
        </h2>
        <HabitTodayProgress
          habit={habitData}
          completion={todayCompletion}
          date={endDate}
          userId={userId}
        />
      </section>

      {habitData.target_value && (
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700 mb-8">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Target
          </h2>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold text-gray-900 dark:text-white">
              {habitData.target_value}
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              {habitData.target_unit || 'units'}
            </span>
          </div>
          {stats.averageValue !== undefined && (
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              Average: {stats.averageValue} {habitData.target_unit || 'units'}
            </p>
          )}
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Schedule
        </h2>
        <p className="text-gray-700 dark:text-gray-300">
          {getScheduleDescription(habitData)}
        </p>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Recent Completions
        </h2>
        {last30DaysCompletions.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-center py-4">
            No completions yet
          </p>
        ) : (
          <div className="space-y-2">
            {last30DaysCompletions.map((completion) => (
              <div
                key={completion.id}
                className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700 last:border-0"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                    <CheckIcon className="w-4 h-4 text-green-600 dark:text-green-400" />
                  </div>
                  <span className="text-gray-700 dark:text-gray-300">
                    {format(new Date(completion.completed_date), 'EEEE, MMM d')}
                  </span>
                </div>
                {completion.value !== null && (
                  <span className="text-gray-900 dark:text-white font-medium">
                    {completion.value} {habitData.target_unit || ''}
                  </span>
                )}
                {completion.input_text && (
                  <span className="text-gray-600 dark:text-gray-400 text-sm max-w-xs truncate">
                    {completion.input_text}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value: number;
  unit: string;
  color: string;
}) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-200 dark:border-gray-700">
      <div className="text-sm text-gray-500 dark:text-gray-400 mb-1">
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span className={`text-2xl font-bold ${color}`}>{value}</span>
        <span className="text-sm text-gray-500 dark:text-gray-400">{unit}</span>
      </div>
    </div>
  );
}

function getHabitTypeLabel(type: string): string {
  switch (type) {
    case 'yes_no':
      return 'Yes/No';
    case 'count':
      return 'Counter';
    case 'timed':
      return 'Timer';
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

function CheckIcon({ className }: { className?: string }) {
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
        d="M5 13l4 4L19 7"
      />
    </svg>
  );
}
