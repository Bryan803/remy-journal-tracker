import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { NotesWorkspace } from '@/components/notes/NotesWorkspace';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import type { Note, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function NotesPage({ searchParams }: { searchParams: Promise<{ note?: string | string[] }> }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const [profileResult, notesResult, params] = await Promise.all([
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
    // Private notes never render on this page.
    supabase.from('notes').select('*').eq('user_id', userId).eq('is_private', false).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }),
    searchParams,
  ]);
  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const noteParam = Array.isArray(params.note) ? params.note[0] : params.note;
  // Break days never count toward a reminder's Late badge.
  const breaks = await loadUserBreaks(supabase, userId, breakLookbackStart(todayKey), todayKey);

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
