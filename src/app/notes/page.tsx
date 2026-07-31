import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { NotesBoard } from '@/components/notes/NotesBoard';
import type { Note } from '@/types/database';

export const dynamic = 'force-dynamic';
export default async function NotesPage() { const supabase = await createClient(); const { data: claims } = await supabase.auth.getClaims(); const userId = claims?.claims.sub; if (!userId) redirect('/login'); const { data } = await supabase.from('notes').select('*').eq('user_id', userId).eq('is_private', false).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }); return <NotesBoard initialNotes={(data ?? []) as Note[]} />; }
