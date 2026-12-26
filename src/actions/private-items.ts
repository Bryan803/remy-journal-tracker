'use server';

import { actionError } from '@/lib/action-error';
import { revalidateApp, revalidateViews } from '@/lib/revalidate-views';
import { getUserClient } from '@/lib/auth/server-client';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { journalEntryImagePaths, removeJournalImageFiles } from '@/lib/storage/journal-files';

export type PrivateItemKind = 'habit' | 'journal' | 'note';

/** Without habits: those are archived instead (setHabitsArchived). */
const deletableTables = { journal: 'journal_entries', note: 'notes' } as const;
export type DeletableItemKind = keyof typeof deletableTables;
const tableByKind = { habit: 'habits', ...deletableTables } as const;

export async function makePrivateItemPublic(
  kind: PrivateItemKind,
  id: string
) {
  const { supabase, user } = await getUserClient();
  if (!user) return { error: new Error('Unauthorized') };
  if (!(await isPrivacyUnlocked())) {
    return { error: actionError('Private items are locked') };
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
  const { supabase, user } = await getUserClient();
  if (!user || !(await isPrivacyUnlocked())) return { error: new Error('Unauthorized') };

  const imagePaths = kind === 'journal' ? await journalEntryImagePaths(supabase, id) : [];
  const { data, error } = await (supabase as any)
    .from(deletableTables[kind])
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_private', true)
    .select('id');

  // Unlocked private items also show on their usual screens.
  if (!error) {
    // No row is deleted once the entry was made public elsewhere: its images stay too.
    if (data?.length) await removeJournalImageFiles(supabase, imagePaths);
    revalidateApp();
  }

  return { error };
}

export async function setPrivateReminderCompleted(
  id: string,
  completed: boolean
) {
  const { supabase, user } = await getUserClient();
  if (!user || !(await isPrivacyUnlocked())) return { error: new Error('Unauthorized') };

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
