import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import type { Category, Habit, HabitCompletion } from '@/types/database';
import { HabitList } from '@/components/habits';

export const dynamic = 'force-dynamic';
interface HabitWithCategory extends Habit { categories: Category | null; }

const PAGE_SIZE = 100;

export default async function HabitsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const params = await searchParams;
  const requestedPage = Number(params.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;
  const from = (page - 1) * PAGE_SIZE;
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');
  const today = new Date().toISOString().slice(0, 10);
  const [habitsResult, completionsResult] = await Promise.all([
    // Request one extra record so the page can offer the next slice without
    // serializing an unbounded habit list during navigation.
    supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false).order('created_at', { ascending: false }).range(from, from + PAGE_SIZE),
    supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', today),
  ]);
  const fetchedHabits = (habitsResult.data ?? []) as HabitWithCategory[];
  const hasNextPage = fetchedHabits.length > PAGE_SIZE;
  const habits = fetchedHabits.slice(0, PAGE_SIZE);
  return <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6"><div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-[var(--accent)]">A little at a time</p><h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">My habits</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Keep the things you want to return to close by.</p></div><Link prefetch={false} href="/habits/new" className="inline-flex min-h-11 w-fit items-center justify-center rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Add habit</Link></div><HabitList habits={habits} completions={(completionsResult.data || []) as HabitCompletion[]} page={page} hasNextPage={hasNextPage} /></div>;
}
