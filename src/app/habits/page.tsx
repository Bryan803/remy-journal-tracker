import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import type { Category, Habit, HabitCompletion, Profile } from '@/types/database';
import { HabitList } from '@/components/habits';

export const dynamic = 'force-dynamic';
interface HabitWithCategory extends Habit { categories: Category | null; }
const PAGE_SIZE = 100;

export default async function HabitsPage({ searchParams }: { searchParams: Promise<{ page?: string; category?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  const [categoriesResult, countRowsResult] = await Promise.all([
    supabase.from('categories').select('*').eq('user_id', userId).order('name'),
    supabase.from('habits').select('id, category_id').eq('user_id', userId).eq('is_active', true).eq('is_private', false),
  ]);
  const categories = (categoriesResult.data ?? []) as Category[];
  const countRows = (countRowsResult.data ?? []) as Array<Pick<Habit, 'id' | 'category_id'>>;

  // No category param now behaves like `?category=all`: the full active, non-private list.
  const selectedCategory = params.category ?? 'all';
  const validCategory = selectedCategory === 'all' || selectedCategory === 'uncategorized' || categories.some((category) => category.id === selectedCategory);
  if (!validCategory) redirect('/habits');

  const counts = new Map<string, number>();
  for (const habit of countRows) counts.set(habit.category_id ?? 'uncategorized', (counts.get(habit.category_id ?? 'uncategorized') ?? 0) + 1);

  const requestedPage = Number(params.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const from = (page - 1) * PAGE_SIZE;
  let habitsQuery = supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false);
  if (selectedCategory === 'uncategorized') habitsQuery = habitsQuery.is('category_id', null);
  else if (selectedCategory !== 'all') habitsQuery = habitsQuery.eq('category_id', selectedCategory);

  const { data: profileData } = await supabase
    .from('profiles')
    .select('timezone')
    .eq('id', userId)
    .maybeSingle();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const today = dateKeyFromDate(new Date(), timeZone);
  const [habitsResult, completionsResult] = await Promise.all([
    habitsQuery.order('created_at', { ascending: false }).range(from, from + PAGE_SIZE),
    supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', today),
  ]);
  const fetchedHabits = (habitsResult.data ?? []) as HabitWithCategory[];

  const categoryChips = categories
    .map((category) => ({ id: category.id, name: category.name, color: category.color, count: counts.get(category.id) ?? 0 }))
    .filter((chip) => chip.count > 0 || chip.id === selectedCategory);
  const uncategorizedCount = counts.get('uncategorized') ?? 0;

  return <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-3xl font-semibold text-[var(--foreground)]">My habits</h1>
      <span className="text-sm text-[var(--muted-foreground)] tabular-nums">{countRows.length} {countRows.length === 1 ? 'habit' : 'habits'}</span>
      <Link href="/habits/new" className="ml-auto inline-flex min-h-11 w-fit items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Add habit
      </Link>
    </div>
    <HabitList
      habits={fetchedHabits.slice(0, PAGE_SIZE)}
      completions={(completionsResult.data ?? []) as HabitCompletion[]}
      page={page}
      hasNextPage={fetchedHabits.length > PAGE_SIZE}
      categoryKey={selectedCategory}
      categoryChips={categoryChips}
      uncategorizedCount={uncategorizedCount}
    />
  </div>;
}
