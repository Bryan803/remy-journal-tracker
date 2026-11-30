'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isRecognizedTimeZone } from '@/lib/time-zone';

const DEFAULT_CALENDAR_FAILURE_THRESHOLD = 65;

type CalendarThresholdRow = { calendar_failure_threshold: number };
type ProfileUpdateTable = {
  update: (values: CalendarThresholdRow | { timezone: string }) => {
    eq: (column: 'id', value: string) => Promise<{ error: unknown }>;
  };
};

export async function getCalendarFailureThreshold() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      data: DEFAULT_CALENDAR_FAILURE_THRESHOLD,
      error: new Error('Unauthorized'),
    };
  }

  const result = await supabase
    .from('profiles')
    .select('calendar_failure_threshold')
    .eq('id', user.id)
    .maybeSingle();

  const data = result.data as unknown as CalendarThresholdRow | null;

  return {
    data:
      data?.calendar_failure_threshold ??
      DEFAULT_CALENDAR_FAILURE_THRESHOLD,
    error: result.error,
  };
}

export async function updateCalendarFailureThreshold(threshold: number) {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
    return { error: new Error('Choose a threshold between 1% and 100%.') };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unable to update calendar settings.') };
  }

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
    error: error ? new Error('Unable to update calendar settings.') : null,
  };
}

export async function updateTimeZone(timeZone: string) {
  if (!isRecognizedTimeZone(timeZone)) {
    return { error: new Error('Choose a recognized time zone.') };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unable to update time zone.') };
  }

  const profiles = supabase.from('profiles') as unknown as ProfileUpdateTable;
  const { error } = await profiles.update({ timezone: timeZone }).eq('id', user.id);

  if (!error) {
    revalidatePath('/', 'layout');
  }

  return { error: error ? new Error('Unable to update time zone.') : null };
}
