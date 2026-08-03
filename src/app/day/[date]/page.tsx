import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { isValid, parseISO, format, addDays, subDays } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { getHabits } from '@/actions/habits';
import { getCompletionsForDateRange } from '@/lib/habits/completions';
import { getJournalEntry } from '@/actions/journal';
import { isHabitDueOnDate } from '@/lib/habits/scheduling';
import type { Habit, HabitCompletion, JournalEntry } from '@/types/database';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function DayViewPage({ params }: PageProps) {
  const { date } = await params;

  const parsedDate = parseISO(date);
  if (!isValid(parsedDate)) {
    notFound();
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const [habitsResult, completionsResult, journalResult] = await Promise.all([
    getHabits(),
    getCompletionsForDateRange(userId, parsedDate, parsedDate),
    getJournalEntry(userId, date),
  ]);

  const habits = (habitsResult.data || []) as Habit[];
  const completions = (completionsResult.data || []) as HabitCompletion[];
  const journalEntry = journalResult.data as JournalEntry | null;

  const scheduledHabits = habits.filter((habit) =>
    isHabitDueOnDate(habit, parsedDate)
  );

  const completionMap = new Map(completions.map((c) => [c.habit_id, c]));

  const prevDate = format(subDays(parsedDate, 1), 'yyyy-MM-dd');
  const nextDate = format(addDays(parsedDate, 1), 'yyyy-MM-dd');
  const today = format(new Date(), 'yyyy-MM-dd');
  const isToday = date === today;
  const isFuture = parsedDate > new Date();

  const completedCount = scheduledHabits.filter(
    (h) => completionMap.get(h.id)?.completed
  ).length;
  const completionRate =
    scheduledHabits.length > 0
      ? Math.round((completedCount / scheduledHabits.length) * 100)
      : 0;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
        >
          <ChevronLeftIcon className="w-5 h-5" />
          Back
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href={`/day/${prevDate}`}
            className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
            aria-label="Previous day"
          >
            <ChevronLeftIcon className="w-5 h-5" />
          </Link>

          {!isToday && (
            <Link
              href={`/day/${today}`}
              className="px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
            >
              Today
            </Link>
          )}

          {!isFuture && (
            <Link
              href={`/day/${nextDate}`}
              className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
              aria-label="Next day"
            >
              <ChevronRightIcon className="w-5 h-5" />
            </Link>
          )}
        </div>
      </div>

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          {format(parsedDate, 'EEEE, MMMM d, yyyy')}
        </h1>
        {isToday && (
          <span className="inline-block mt-2 px-2 py-1 text-xs font-medium bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded">
            Today
          </span>
        )}
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Daily Summary
        </h2>
        <div className="grid grid-cols-3 gap-4">
          <div className="text-center">
            <div className="text-3xl font-bold text-gray-900 dark:text-white">
              {scheduledHabits.length}
            </div>
            <div className="text-sm text-gray-500 dark:text-gray-400">
              Habits
            </div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-bold text-green-600 dark:text-green-400">
              {completedCount}
            </div>
            <div className="text-sm text-gray-500 dark:text-gray-400">
              Completed
            </div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">
              {completionRate}%
            </div>
            <div className="text-sm text-gray-500 dark:text-gray-400">Rate</div>
          </div>
        </div>
      </div>

      <div className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Habits ({scheduledHabits.length})
        </h2>
        {scheduledHabits.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-center py-8">
            No habits scheduled for this day
          </p>
        ) : (
          <div className="space-y-3">
            {scheduledHabits.map((habit) => {
              const completion = completionMap.get(habit.id);
              const isCompleted = completion?.completed;

              return (
                <div
                  key={habit.id}
                  className={`flex items-center justify-between p-4 rounded-lg border ${
                    isCompleted
                      ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
                      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center ${
                        isCompleted
                          ? 'bg-green-500 text-white'
                          : 'bg-gray-200 dark:bg-gray-700'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckIcon className="w-5 h-5" />
                      ) : (
                        <HabitTypeIcon type={habit.type} />
                      )}
                    </div>
                    <div>
                      <Link
                        href={`/habits/${habit.id}`}
                        className="font-medium text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {habit.name}
                      </Link>
                      <div className="text-sm text-gray-500 dark:text-gray-400">
                        {getHabitTypeLabel(habit.type)}
                        {habit.target_value &&
                          ` · Target: ${habit.target_value} ${habit.target_unit || ''}`}
                      </div>
                    </div>
                  </div>

                  {completion && (
                    <div className="text-right">
                      {completion.value !== null && (
                        <div className="text-lg font-semibold text-gray-900 dark:text-white">
                          {completion.value} {habit.target_unit || ''}
                        </div>
                      )}
                      {completion.input_text && (
                        <div className="text-sm text-gray-600 dark:text-gray-400 max-w-xs truncate">
                          {completion.input_text}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Journal Entry
          </h2>
          <Link
            href={`/journal/${date}`}
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
          >
            {journalEntry ? 'Edit' : 'Write'} Entry
          </Link>
        </div>

        {journalEntry?.content_markdown ? (
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
            <div className="prose dark:prose-invert max-w-none text-gray-700 dark:text-gray-300 line-clamp-6">
              {journalEntry.content_markdown}
            </div>
          </div>
        ) : (
          <div className="bg-gray-50 dark:bg-gray-800/50 rounded-xl p-8 text-center border border-dashed border-gray-300 dark:border-gray-700">
            <p className="text-gray-500 dark:text-gray-400 mb-4">
              No journal entry for this day
            </p>
            <Link
              href={`/journal/${date}`}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              <PencilIcon className="w-4 h-4" />
              Write Entry
            </Link>
          </div>
        )}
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
    case 'time':
      return 'Time';
    case 'input':
      return 'Input';
    default:
      return type;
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

function PencilIcon({ className }: { className?: string }) {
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
        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
      />
    </svg>
  );
}

function HabitTypeIcon({ type }: { type: string }) {
  const className = 'w-4 h-4 text-gray-500 dark:text-gray-400';

  switch (type) {
    case 'yes_no':
      return <CheckIcon className={className} />;
    case 'count':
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
            d="M7 20l4-16m2 16l4-16M6 9h14M4 15h14"
          />
        </svg>
      );
    case 'timed':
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
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      );
    case 'time':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case 'input':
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
            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
          />
        </svg>
      );
    default:
      return null;
  }
}
