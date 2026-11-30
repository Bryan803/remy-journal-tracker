import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { loadListTasks } from '@/lib/tasks/load';
import { TasksView } from '@/components/tasks';
import type { Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

async function TasksPage({ searchParams }: { searchParams: Promise<{ task?: string | string[] }> }) {
  const [supabase, { data: claims }] = await Promise.all([createClient(), getCurrentUserClaims()]);
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const profileResult = await getCurrentProfile();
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

export default withServerTimingPage('page:/tasks', TasksPage);
