import type { createClient } from '@/lib/supabase/server';

/** Reminders the Home Reminders card lists: the earliest open ones. */
export const HOME_REMINDER_LIMIT = 5;

/** The card's open, public reminders, earliest first; id breaks ties so the cut is stable. */
export function loadHomeReminders(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  return supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_private', false)
    .order('reminder_at').order('id').limit(HOME_REMINDER_LIMIT);
}
