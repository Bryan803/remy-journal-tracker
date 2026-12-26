import type { createClient } from '@/lib/supabase/server';
import { selectAllPages } from '@/lib/supabase/paging';
import type { Note } from '@/types/database';

/** Every public note and reminder, pinned first then newest. The Notes page filters them all in the browser. */
export function loadPublicNotes(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  return selectAllPages<Note>((from, to) => supabase.from('notes').select('*').eq('user_id', userId).eq('is_private', false)
    .order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).order('id').range(from, to));
}
