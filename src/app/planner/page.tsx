import { getCurrentProfile, getCurrentUserClaims, loadPlannerPreferencesForUser } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import { assertDateKey, dateKeyFromDate, startOfCalendarWeek } from '@/lib/calendar-date';
import { loadPlannerWeekForUser } from '@/lib/planner/load-week';
import { buildPlannerReminderCues } from '@/lib/planner/reminders';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function safeDateKey(value: string | undefined, fallback: string) {
  if (!value) return fallback;
  try { assertDateKey(value); return value; } catch { return fallback; }
}

async function PlannerPage({ searchParams }: { searchParams: Promise<{ date?: string; orientation?: string; view?: string }> }) {
  // Claims, profile (which waits on the same cached claims), privacy cookie and params resolve together.
  const [supabase, { data: claims }, { data: profileData }, includePrivate, params] = await Promise.all([
    createClient(), getCurrentUserClaims(), getCurrentProfile(), isPrivacyUnlocked(), searchParams,
  ]);
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const timeZone = profileData?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const selectedDate = safeDateKey(params.date, todayKey);
  const orientation = params.orientation === 'horizontal' ? 'horizontal' : 'vertical';
  const view = params.view === 'day' ? 'day' : 'week';
  const [data, { data: preferences }] = await Promise.all([
    loadPlannerWeekForUser({ supabase, userId, timeZone, includePrivate }, startOfCalendarWeek(selectedDate), selectedDate),
    loadPlannerPreferencesForUser(supabase, userId),
  ]);
  const reminderCues = buildPlannerReminderCues(data.occurrences, data.timeZone);
  return <PlannerWorkspace initialData={data} reminderCues={reminderCues} todayKey={todayKey} initialOrientation={orientation} initialView={view} workingHours={{ start: preferences.workStart, end: preferences.workEnd }} autoResolve={preferences.autoResolve} />;
}

export default withServerTimingPage('page:/planner', PlannerPage);
