import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { TaskBacklog } from '@/components/tasks';
import type { Profile, Task } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function TasksPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const [tasksResult, profileResult] = await Promise.all([
    supabase.from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at'),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  if (tasksResult.error) throw tasksResult.error;
  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  // Break days never count toward a task's Late badge.
  const breaks = await loadUserBreaks(supabase, userId, breakLookbackStart(todayKey), todayKey);
  return <div className="mx-auto w-full max-w-4xl py-3 sm:py-6"><TaskBacklog initialTasks={(tasksResult.data ?? []) as Task[]} todayKey={todayKey} breakDays={[...breaks.days]} /></div>;
}
