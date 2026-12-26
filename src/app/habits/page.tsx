import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { loadUserBreaks } from '@/lib/breaks/server';
import { habitLatenessHistoryStart } from '@/lib/habits/lateness';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { streakChipsAsOf } from '@/lib/habits/streak-chips';
import type { Category, Habit, HabitCompletion } from '@/types/database';
import { HabitList } from '@/components/habits';

export const dynamic = 'force-dynamic';
interface HabitWithCategory extends Habit { categories: Category | null; }
const PAGE_SIZE = 100;

async function HabitsPage({ searchParams }: { searchParams: Promise<{ page?: string; category?: string }> }) {
  const [params, supabase, { data: claimsData }] = await Promise.all([searchParams, createClient(), getCurrentUserClaims()]);
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  // No category param now behaves like `?category=all`: the full active, non-private list.
  const selectedCategory = params.category ?? 'all';
  const requestedPage = Number(params.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const from = (page - 1) * PAGE_SIZE;
  const showingArchived = selectedCategory === 'archived';
  let habitsQuery = supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', !showingArchived).eq('is_private', false);
  if (selectedCategory === 'uncategorized') habitsQuery = habitsQuery.is('category_id', null);
  else if (selectedCategory !== 'all' && !showingArchived) habitsQuery = habitsQuery.eq('category_id', selectedCategory);

  // One wave: the page's habits are read alongside the category check; an unknown category redirects below.
  // Today's entries, plus the bounded lateness history and its break days for the streak chips, start as soon as
  // the profile's time zone is known, still inside this wave.
  const [categoriesResult, countRowsResult, habitsResult, { timeZone, today, completionsResult, history, breaks }] = await Promise.all([
    supabase.from('categories').select('*').eq('user_id', userId).order('name'),
    supabase.from('habits').select('id, category_id, is_active').eq('user_id', userId).eq('is_private', false),
    habitsQuery.order('created_at', { ascending: false }).range(from, from + PAGE_SIZE),
    getCurrentProfile().then(async ({ data: profileData }) => {
      const timeZone = profileData?.timezone ?? 'UTC';
      const today = dateKeyFromDate(new Date(), timeZone);
      const [completionsResult, history, breaks] = await Promise.all([
        supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', today),
        loadHabitLatenessHistory(supabase, userId, today),
        loadUserBreaks(supabase, userId, habitLatenessHistoryStart(today), today),
      ]);
      return { timeZone, today, completionsResult, history, breaks };
    }),
  ]);
  const categories = (categoriesResult.data ?? []) as Category[];
  const allRows = (countRowsResult.data ?? []) as Array<Pick<Habit, 'id' | 'category_id' | 'is_active'>>;
  const countRows = allRows.filter((habit) => habit.is_active);

  const validCategory = selectedCategory === 'all' || selectedCategory === 'uncategorized' || showingArchived || categories.some((category) => category.id === selectedCategory);
  if (!validCategory) redirect('/habits');

  const counts = new Map<string, number>();
  for (const habit of countRows) counts.set(habit.category_id ?? 'uncategorized', (counts.get(habit.category_id ?? 'uncategorized') ?? 0) + 1);

  const fetchedHabits = (habitsResult.data ?? []) as HabitWithCategory[];
  const shownHabits = fetchedHabits.slice(0, PAGE_SIZE);
  // Completions of hidden private habits must not reach the browser.
  const shownIds = new Set(shownHabits.map((habit) => habit.id));
  const completions = ((completionsResult.data ?? []) as HabitCompletion[]).filter((completion) => shownIds.has(completion.habit_id));
  // A failed history read shows no chips rather than guessing.
  const streaks = history ? streakChipsAsOf(shownHabits, history, today, timeZone, breaks.days) : {};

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
      habits={shownHabits}
      completions={completions}
      streaks={streaks}
      page={page}
      hasNextPage={fetchedHabits.length > PAGE_SIZE}
      categoryKey={selectedCategory}
      categoryChips={categoryChips}
      uncategorizedCount={uncategorizedCount}
      archivedCount={allRows.length - countRows.length}
    />
  </div>;
}

export default withServerTimingPage('page:/habits', HabitsPage);
