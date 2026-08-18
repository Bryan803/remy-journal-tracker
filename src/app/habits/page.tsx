import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import type { Category, Habit, HabitCompletion, Profile } from '@/types/database';
import { HabitCategoryDirectory, HabitList } from '@/components/habits';

export const dynamic = 'force-dynamic';
interface HabitWithCategory extends Habit { categories: Category | null; }
const PAGE_SIZE = 100;

export default async function HabitsPage({ searchParams }: { searchParams: Promise<{ page?: string; category?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  const [categoriesResult, countRowsResult, profileResult] = await Promise.all([
    supabase.from('categories').select('*').eq('user_id', userId).order('name'),
    supabase.from('habits').select('id, category_id').eq('user_id', userId).eq('is_active', true).eq('is_private', false),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const categories = (categoriesResult.data ?? []) as Category[];
  const countRows = (countRowsResult.data ?? []) as Array<Pick<Habit, 'id' | 'category_id'>>;
  const selectedCategory = params.category;

  if (!selectedCategory) {
    const counts = new Map<string, number>();
    for (const habit of countRows) counts.set(habit.category_id ?? 'uncategorized', (counts.get(habit.category_id ?? 'uncategorized') ?? 0) + 1);
    return <PageShell><HabitCategoryDirectory categories={categories} counts={Object.fromEntries(counts)} totalCount={countRows.length} /></PageShell>;
  }

  const validCategory = selectedCategory === 'all' || selectedCategory === 'uncategorized' || categories.some((category) => category.id === selectedCategory);
  if (!validCategory) redirect('/habits');
  const requestedPage = Number(params.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const from = (page - 1) * PAGE_SIZE;
  let habitsQuery = supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false);
  if (selectedCategory === 'uncategorized') habitsQuery = habitsQuery.is('category_id', null);
  else if (selectedCategory !== 'all') habitsQuery = habitsQuery.eq('category_id', selectedCategory);

  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const today = dateKeyFromDate(new Date(), timeZone);
  const [habitsResult, completionsResult] = await Promise.all([
    habitsQuery.order('created_at', { ascending: false }).range(from, from + PAGE_SIZE),
    supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', today),
  ]);
  const fetchedHabits = (habitsResult.data ?? []) as HabitWithCategory[];
  const selectedCategoryName = selectedCategory === 'all' ? 'All habits' : selectedCategory === 'uncategorized' ? 'Uncategorized' : categories.find((category) => category.id === selectedCategory)?.name ?? 'Habits';

  return <PageShell>
    <div className="mb-5 flex flex-wrap items-center gap-3"><Link prefetch={false} href="/habits" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#477760] hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">← Categories</Link><div aria-hidden="true" className="h-5 w-px bg-[var(--border)]" /><h2 className="text-xl font-semibold">{selectedCategoryName}</h2></div>
    <HabitList habits={fetchedHabits.slice(0, PAGE_SIZE)} completions={(completionsResult.data ?? []) as HabitCompletion[]} page={page} hasNextPage={fetchedHabits.length > PAGE_SIZE} categoryKey={selectedCategory} />
  </PageShell>;
}

function PageShell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6"><div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-[var(--accent)]">A little at a time</p><h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">My habits</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Choose a category, then focus on the habits inside it.</p></div><Link prefetch={false} href="/habits/new" className="inline-flex min-h-11 w-fit items-center justify-center rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Add habit</Link></div>{children}</div>;
}
