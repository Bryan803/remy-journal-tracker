import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { loadListTasks } from '@/lib/tasks/load';
import { TasksView } from '@/components/tasks';
import type { Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ task?: string | string[] }> }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const profileResult = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const [tasks, breaks, params] = await Promise.all([
    loadListTasks(supabase, userId, todayKey),
    // Break days never count toward a task's Late badge.
    loadUserBreaks(supabase, userId, breakLookbackStart(todayKey), todayKey),
    searchParams,
  ]);
  // `?task=<id>` (from a Home row) opens that task's sheet; an id not in the list opens nothing.
  const taskParam = Array.isArray(params.task) ? params.task[0] : params.task;
  return <div className="mx-auto w-full max-w-4xl py-3 sm:py-6"><TasksView tasks={tasks} todayKey={todayKey} timeZone={timeZone} breakDays={[...breaks.days]} initialOpenTaskId={taskParam ?? null} /></div>;
}
