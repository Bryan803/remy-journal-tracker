import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { NotesWorkspace } from '@/components/notes/NotesWorkspace';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import type { Note } from '@/types/database';

export const dynamic = 'force-dynamic';

async function NotesPage({ searchParams }: { searchParams: Promise<{ note?: string | string[] }> }) {
  const [supabase, { data: claims }] = await Promise.all([createClient(), getCurrentUserClaims()]);
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const [{ timeZone, todayKey, breaks }, notesResult, params] = await Promise.all([
    getCurrentProfile().then(async ({ data: profileData }) => {
      const zone = profileData?.timezone ?? 'UTC';
      const today = dateKeyFromDate(new Date(), zone);
      // Break days never count toward a reminder's Late badge.
      return { timeZone: zone, todayKey: today, breaks: await loadUserBreaks(supabase, userId, breakLookbackStart(today), today) };
    }),
    // Private notes never render on this page. The page lists, searches and filters every note, so the read is not bounded.
    supabase.from('notes').select('*').eq('user_id', userId).eq('is_private', false).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }),
    searchParams,
  ]);
  const noteParam = Array.isArray(params.note) ? params.note[0] : params.note;

  return (
    <NotesWorkspace
      initialNotes={(notesResult.data ?? []) as Note[]}
      timeZone={timeZone}
      todayKey={todayKey}
      breakDays={[...breaks.days]}
      initialNoteId={noteParam ?? null}
    />
  );
}

export default withServerTimingPage('page:/notes', NotesPage);
