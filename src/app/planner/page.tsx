import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { loadPlannerWeek } from '@/actions/planner';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import { assertDateKey, dateKeyFromDate, startOfCalendarWeek } from '@/lib/calendar-date';
import { buildPlannerReminderCues } from '@/lib/planner/reminders';
import { createClient } from '@/lib/supabase/server';
import type { Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

function safeDateKey(value: string | undefined, fallback: string) {
  if (!value) return fallback;
  try { assertDateKey(value); return value; } catch { return fallback; }
}

export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ date?: string; orientation?: string; view?: string }> }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const { data: profileData } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const params = await searchParams;
  const selectedDate = safeDateKey(params.date, todayKey);
  const orientation = params.orientation === 'horizontal' ? 'horizontal' : 'vertical';
  const view = params.view === 'day' ? 'day' : 'week';
  const data = await loadPlannerWeek(startOfCalendarWeek(selectedDate), selectedDate);
  const reminderCues = buildPlannerReminderCues(data.occurrences, data.timeZone);
  return <Suspense fallback={<PlannerLoading />}><PlannerWorkspace initialData={data} reminderCues={reminderCues} todayKey={todayKey} initialOrientation={orientation} initialView={view} /></Suspense>;
}

function PlannerLoading() {
  return <div className="space-y-4" aria-label="Loading planner"><div className="h-28 animate-pulse rounded-2xl bg-[var(--secondary)]" /><div className="h-[60vh] animate-pulse rounded-2xl bg-[var(--secondary)]" /></div>;
}
