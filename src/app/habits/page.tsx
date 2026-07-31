import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import type { Habit, Category } from '@/types/database';

export const dynamic = 'force-dynamic';

interface HabitWithCategory extends Habit {
  categories: Category | null;
}

export default async function HabitsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const { data: habits } = await supabase
    .from('habits')
    .select(
      `
      *,
      categories (*)
    `
    )
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('name');
  const habitsList = (habits || []) as HabitWithCategory[];

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          My Habits
        </h1>
        <Link
          href="/habits/new"
          className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
        >
          Add Habit
        </Link>
      </div>

      {habitsList.length === 0 ? (
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-xl p-8 text-center border border-dashed border-gray-300 dark:border-gray-700">
          <p className="text-gray-500 dark:text-gray-400 mb-4">
            No habits yet. Create your first habit to get started!
          </p>
          <Link
            href="/habits/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
          >
            Create Habit
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {habitsList.map((habit) => (
            <Link
              key={habit.id}
              href={`/habits/${habit.id}`}
              className="block bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {habit.categories && (
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: habit.categories.color }}
                    />
                  )}
                  <div>
                    <div className="font-medium text-gray-900 dark:text-white">
                      {habit.name}
                    </div>
                    <div className="text-sm text-gray-500 dark:text-gray-400">
                      {getHabitTypeLabel(habit.type)} ·{' '}
                      {getScheduleLabel(habit)}
                    </div>
                  </div>
                </div>
                <ChevronRightIcon className="w-5 h-5 text-gray-400" />
              </div>
            </Link>
          ))}
        </div>
      )}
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

function getScheduleLabel(habit: Habit): string {
  switch (habit.schedule_type) {
    case 'daily':
      return 'Daily';
    case 'specific_days':
      return 'Specific days';
    case 'times_per_week': {
      const times = (habit.schedule_config as { times?: number })?.times || 1;
      return `${times}x per week`;
    }
    case 'every_x_days': {
      const interval =
        (habit.schedule_config as { interval?: number })?.interval || 1;
      return `Every ${interval} days`;
    }
    default:
      return 'Custom';
  }
}

function ChevronRightIcon({ className }: { className?: string }) {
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
        d="M9 5l7 7-7 7"
      />
    </svg>
  );
}
