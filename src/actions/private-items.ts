'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isPrivacyUnlocked } from '@/lib/privacy';

export type PrivateItemKind = 'habit' | 'journal' | 'note';

const tableByKind = {
  habit: 'habits',
  journal: 'journal_entries',
  note: 'notes',
} as const;

export async function makePrivateItemPublic(
  kind: PrivateItemKind,
  id: string
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }
  if (!(await isPrivacyUnlocked())) {
    return { error: new Error('Private items are locked') };
  }

  const { error } = await (supabase as any)
    .from(tableByKind[kind])
    .update({ is_private: false })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_private', true);

  if (!error) {
    revalidatePath('/private');
    revalidatePath(kind === 'habit' ? '/habits' : kind === 'journal' ? '/journal' : '/notes');
  }

  return { error };
}

export async function deletePrivateItem(kind: PrivateItemKind, id: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || !(await isPrivacyUnlocked())) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await (supabase as any)
    .from(tableByKind[kind])
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_private', true);

  if (!error) {
    revalidatePath('/private');
  }

  return { error };
}

export async function setPrivateReminderCompleted(
  id: string,
  completed: boolean
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || !(await isPrivacyUnlocked())) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await (supabase as any)
    .from('notes')
    .update({ is_completed: completed, is_dismissed: false })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_private', true)
    .eq('type', 'reminder');

  if (!error) {
    revalidatePath('/private');
  }

  return { error };
}
