'use server';

import { revalidateApp, revalidateViews } from '@/lib/revalidate-views';
import { createClient } from '@/lib/supabase/server';
import { isPrivacyUnlocked } from '@/lib/privacy';

export type PrivateItemKind = 'habit' | 'journal' | 'note';

/** Without habits: those are archived instead (setHabitsArchived). */
const deletableTables = { journal: 'journal_entries', note: 'notes' } as const;
export type DeletableItemKind = keyof typeof deletableTables;
const tableByKind = { habit: 'habits', ...deletableTables } as const;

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
    // A public item now shows on every screen that lists its kind.
    revalidateApp();
  }

  return { error };
}

export async function deletePrivateItem(kind: DeletableItemKind, id: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || !(await isPrivacyUnlocked())) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await (supabase as any)
    .from(deletableTables[kind])
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_private', true);

  // Unlocked private items also show on their usual screens.
  if (!error) {
    revalidateApp();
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
    revalidateViews('notes');
  }

  return { error };
}
