'use server';

import { createClient } from '@/lib/supabase/server';
import type { Note, NoteType } from '@/types/database';

export interface NoteInput { title: string; body: string; type: NoteType; reminder_at?: string | null; is_pinned?: boolean; is_private?: boolean; }

async function currentUser() { const supabase = await createClient(); const { data: { user }, error } = await supabase.auth.getUser(); return { supabase, user, error }; }
export async function getNotes() { const { supabase, user, error } = await currentUser(); if (error || !user) return { data: null, error: new Error('Unauthorized') }; const result = await supabase.from('notes').select('*').eq('user_id', user.id).eq('is_private', false).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }); return { data: result.data as Note[] | null, error: result.error }; }
export async function saveNote(input: NoteInput, id?: string) { const { supabase, user, error } = await currentUser(); if (error || !user) return { data: null, error: new Error('Unauthorized') }; const payload = { ...input, reminder_at: input.type === 'reminder' ? input.reminder_at ?? null : null }; const result = id ? await (supabase as any).from('notes').update(payload).eq('id', id).eq('user_id', user.id).select().single() : await (supabase as any).from('notes').insert({ ...payload, user_id: user.id }).select().single(); return { data: result.data as Note | null, error: result.error }; }
export async function setNoteStatus(id: string, status: 'active' | 'completed' | 'dismissed') { const { supabase, user, error } = await currentUser(); if (error || !user) return { error: new Error('Unauthorized') }; const values = status === 'completed' ? { is_completed: true, is_dismissed: false } : status === 'dismissed' ? { is_completed: false, is_dismissed: true } : { is_completed: false, is_dismissed: false }; const result = await (supabase as any).from('notes').update(values).eq('id', id).eq('user_id', user.id); return { error: result.error }; }
export async function deleteNote(id: string) { const { supabase, user, error } = await currentUser(); if (error || !user) return { error: new Error('Unauthorized') }; const result = await (supabase as any).from('notes').delete().eq('id', id).eq('user_id', user.id); return { error: result.error }; }
