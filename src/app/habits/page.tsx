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
    <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#6c8777]">A little at a time</p>
          <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
            My habits
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Keep the things you want to return to close by.
          </p>
        </div>
        <Link
          href="/habits/new"
          className="inline-flex w-fit items-center justify-center rounded-xl bg-[#356859] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#294f43] dark:bg-[#78a897] dark:hover:bg-[#629181]"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add habit
        </Link>
      </div>

      {habitsList.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#c9d8ca] bg-[#fbf8f2] p-10 text-center dark:border-[#496051] dark:bg-[#222b24]">
          <p className="mx-auto max-w-sm text-[var(--muted-foreground)]">
            Nothing to tend yet. Start with one small promise to yourself.
          </p>
          <Link
            href="/habits/new"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#356859] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#294f43] dark:bg-[#78a897]"
          >
            Create habit
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {habitsList.map((habit) => (
            <Link
              key={habit.id}
              href={`/habits/${habit.id}`}
              className="group block rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] transition-all hover:-translate-y-0.5 hover:border-[#c7d9ca] hover:shadow-[0_14px_32px_rgb(48_61_52_/_0.11)] dark:hover:border-[#526b58]"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {habit.categories && (
                    <div
                      className="h-3 w-3 rounded-full ring-4 ring-black/5 dark:ring-white/5"
                      style={{ backgroundColor: habit.categories.color }}
                    />
                  )}
                  <div>
                    <div className="font-semibold text-[var(--card-foreground)]">
                      {habit.name}
                    </div>
                    <div className="mt-1 text-sm text-[var(--muted-foreground)]">
                      {getHabitTypeLabel(habit.type)} ·{' '}
                      {getScheduleLabel(habit)}
                    </div>
                  </div>
                </div>
                <ChevronRightIcon className="h-5 w-5 text-[#99aa9d] transition-transform group-hover:translate-x-0.5" />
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

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}
