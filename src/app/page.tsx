import { redirect } from 'next/navigation';
import { addDays, endOfMonth, startOfMonth, subDays } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { getCompletionsForDateRange } from '@/lib/habits/completions';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { Category, Habit, HabitCompletion } from '@/types/database';

export const dynamic = 'force-dynamic';

type HabitWithCategory = Habit & { categories: Category | null };

export default async function Home() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const now = new Date();
  const calendarStart = subDays(startOfMonth(now), 7);
  const calendarEnd = addDays(endOfMonth(now), 7);

  const [habitsResult, completionsResult, journalResult] = await Promise.all([
    supabase
      .from('habits')
      .select('*, categories (*)')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('name'),
    getCompletionsForDateRange(userId, calendarStart, calendarEnd),
    supabase
      .from('journal_entries')
      .select('id')
      .eq('user_id', userId)
      .eq('entry_date', now.toISOString().slice(0, 10))
      .maybeSingle(),
  ]);

  return (
    <HomeDashboard
      userId={userId}
      habits={(habitsResult.data ?? []) as HabitWithCategory[]}
      initialCompletions={(completionsResult.data ?? []) as HabitCompletion[]}
      hasJournalEntry={Boolean(journalResult.data)}
    />
  );
}
