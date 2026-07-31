import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import type { Category, Habit } from '@/types/database';
import { HabitList } from '@/components/habits';

export const dynamic = 'force-dynamic';
interface HabitWithCategory extends Habit { categories: Category | null; }

export default async function HabitsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');
  const { data: habits } = await supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false).order('name');
  return <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6"><div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-[#6c8777]">A little at a time</p><h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">My habits</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Keep the things you want to return to close by.</p></div><Link href="/habits/new" className="inline-flex w-fit items-center justify-center rounded-xl bg-[#356859] px-4 py-2.5 text-sm font-semibold text-white shadow-sm">Add habit</Link></div><HabitList habits={(habits || []) as HabitWithCategory[]} /></div>;
}
