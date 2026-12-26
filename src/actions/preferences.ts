'use server';

import { revalidatePath } from 'next/cache';
import { actionError } from '@/lib/action-error';
import { getUserClient } from '@/lib/auth/server-client';
import { isRecognizedTimeZone } from '@/lib/time-zone';
import { loadPlannerPreferencesForUser } from '@/lib/auth/current';
import { DEFAULT_PLANNER_PREFERENCES, validateWorkingHours } from '@/lib/planner/working-hours';

type CalendarThresholdRow = { calendar_failure_threshold: number };
type WorkingHoursRow = { planner_work_start: string; planner_work_end: string };
type AutoResolveRow = { planner_auto_resolve: boolean };
type ProfileUpdateTable = {
  update: (values: CalendarThresholdRow | { timezone: string } | WorkingHoursRow | AutoResolveRow) => {
    eq: (column: 'id', value: string) => Promise<{ error: unknown }>;
  };
};

export async function updateCalendarFailureThreshold(threshold: number) {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
    return { error: actionError('Choose a threshold between 1% and 100%.') };
  }

  const { supabase, user } = await getUserClient();
  if (!user) return { error: actionError('Unable to update calendar settings.') };

  const profiles = supabase.from('profiles') as unknown as ProfileUpdateTable;
  const { error } = await profiles
    .update({ calendar_failure_threshold: threshold })
    .eq('id', user.id);

  if (!error) {
    revalidatePath('/');
    revalidatePath('/settings');
    revalidatePath('/stats');
  }

  return {
    error: error ? actionError('Unable to update calendar settings.') : null,
  };
}

export async function updateTimeZone(timeZone: string) {
  if (!isRecognizedTimeZone(timeZone)) {
    return { error: actionError('Choose a recognized time zone.') };
  }

  const { supabase, user } = await getUserClient();
  if (!user) return { error: actionError('Unable to update time zone.') };

  const profiles = supabase.from('profiles') as unknown as ProfileUpdateTable;
  const { error } = await profiles.update({ timezone: timeZone }).eq('id', user.id);

  if (!error) {
    revalidatePath('/', 'layout');
  }

  return { error: error ? actionError('Unable to update time zone.') : null };
}

export async function getPlannerPreferences() {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: { ...DEFAULT_PLANNER_PREFERENCES }, error: new Error('Unauthorized') };

  return loadPlannerPreferencesForUser(supabase, user.id);
}

function revalidatePlannerPreferences() {
  revalidatePath('/planner');
  revalidatePath('/settings/planner');
}

export async function updatePlannerWorkingHours(start: string, end: string) {
  const invalid = validateWorkingHours(start, end);
  if (invalid) return { error: actionError(invalid) };

  const { supabase, user } = await getUserClient();
  if (!user) return { error: actionError('Unable to update working hours.') };

  const profiles = supabase.from('profiles') as unknown as ProfileUpdateTable;
  const { error } = await profiles
    .update({ planner_work_start: start, planner_work_end: end })
    .eq('id', user.id);

  if (!error) revalidatePlannerPreferences();

  return { error: error ? actionError('Unable to update working hours.') : null };
}

export async function updatePlannerAutoResolve(enabled: boolean) {
  if (typeof enabled !== 'boolean') {
    return { error: actionError('Unable to update Planner settings.') };
  }

  const { supabase, user } = await getUserClient();
  if (!user) return { error: actionError('Unable to update Planner settings.') };

  const profiles = supabase.from('profiles') as unknown as ProfileUpdateTable;
  const { error } = await profiles.update({ planner_auto_resolve: enabled }).eq('id', user.id);

  if (!error) revalidatePlannerPreferences();

  return { error: error ? actionError('Unable to update Planner settings.') : null };
}
