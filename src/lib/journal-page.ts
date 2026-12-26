import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { isMatch } from 'date-fns';
import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { createClient } from '@/lib/supabase/server';
import type { JournalEntry } from '@/types/database';

/**
 * The signed-in user's journal entry and time zone for a journal page's `date`: a malformed date is a 404, a signed-out visitor goes
 * to /login, and a private entry goes to /private while Private is locked.
 */
export async function loadJournalPageEntry(date: string) {
  if (!isMatch(date, 'yyyy-MM-dd')) notFound();
  const [supabase, { data: claims }, { data: profile }] = await Promise.all([createClient(), getCurrentUserClaims(), getCurrentProfile()]);
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');
  const { data, error } = await supabase.from('journal_entries').select('*').eq('user_id', userId).eq('entry_date', date).maybeSingle();
  if (error) throw new Error(error.message);
  const entry = data as JournalEntry | null;
  if (entry?.is_private && !(await isPrivacyUnlocked())) redirect('/private');
  return { supabase, userId, entry, timeZone: profile?.timezone ?? 'UTC' };
}
