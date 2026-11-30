'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidateViews } from '@/lib/revalidate-views';
import {
  validateNoteContent,
  validateNoteInput,
  type NoteContentInput,
  type NoteInput,
  type NoteValues,
} from '@/lib/notes/validation';
import type { Note } from '@/types/database';

export type { NoteInput, NoteContentInput };

const UNAUTHORIZED = 'Unauthorized';

type NoteWriteResult = Promise<{ data: unknown; error: Error | null }>;
type NoteMutationTable = {
  insert: (values: NoteValues & { user_id: string }) => {
    select: () => { single: () => NoteWriteResult };
  };
  update: (values: Partial<Note>) => {
    eq: (column: 'id', value: string) => {
      eq: (column: 'user_id', value: string) => NoteWriteResult & {
        select: () => { single: () => NoteWriteResult };
      };
    };
  };
};

// The generated Database type does not model write payloads for notes, so
// writes go through this narrow typed view instead of `any`.
function notesTable(supabase: Awaited<ReturnType<typeof createClient>>) {
  return supabase.from('notes') as unknown as NoteMutationTable;
}

async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return { supabase, user, error };
}

export async function getNotes() {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { data: null, error: new Error(UNAUTHORIZED) };

  const result = await supabase
    .from('notes')
    .select('*')
    .eq('user_id', user.id)
    .eq('is_private', false)
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false });

  return { data: result.data as Note[] | null, error: result.error };
}

export async function saveNote(input: NoteInput, id?: string) {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { data: null, error: new Error(UNAUTHORIZED) };

  const validation = validateNoteInput(input);
  if (!validation.ok) return { data: null, error: new Error(validation.message) };
  const { is_pinned, is_private, ...fields } = validation.value;

  const result = id
    ? await notesTable(supabase)
        .update({
          ...fields,
          // Omitted flags stay untouched on edit (e.g. do not unpin).
          ...(typeof input.is_pinned === 'boolean' && { is_pinned }),
          ...(typeof input.is_private === 'boolean' && { is_private }),
        })
        .eq('id', id)
        .eq('user_id', user.id)
        .select()
        .single()
    : await notesTable(supabase)
        .insert({ ...fields, is_pinned, is_private, user_id: user.id })
        .select()
        .single();

  if (!result.error) revalidateViews('notes');
  return { data: result.data as Note | null, error: result.error };
}

/** In-place autosave: owner-scoped partial update of title and/or body only. */
export async function updateNoteContent(id: string, input: NoteContentInput) {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { data: null, error: new Error(UNAUTHORIZED) };

  const validation = validateNoteContent(input);
  if (!validation.ok) return { data: null, error: new Error(validation.message) };

  const result = await notesTable(supabase)
    .update(validation.value)
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  if (!result.error) revalidateViews('notes');
  return { data: result.data as Note | null, error: result.error };
}

export async function setNoteStatus(id: string, status: 'active' | 'completed') {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { error: new Error(UNAUTHORIZED) };

  const result = await notesTable(supabase)
    .update({ is_completed: status === 'completed', is_dismissed: false })
    .eq('id', id)
    .eq('user_id', user.id);

  if (!result.error) revalidateViews('notes');
  return { error: result.error };
}

export async function setNotePinned(id: string, pinned: boolean) {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { error: new Error(UNAUTHORIZED) };

  const result = await notesTable(supabase)
    .update({ is_pinned: pinned === true })
    .eq('id', id)
    .eq('user_id', user.id);

  if (!result.error) revalidateViews('notes');
  return { error: result.error };
}

export async function deleteNote(id: string) {
  const { supabase, user, error } = await currentUser();
  if (error || !user) return { error: new Error(UNAUTHORIZED) };

  const result = await supabase
    .from('notes')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (!result.error) revalidateViews('notes');
  return { error: result.error };
}
