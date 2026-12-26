import type { createClient } from '@/lib/supabase/server';

export const BUCKET_NAME = 'journal-images';

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export function isStoragePath(value: string): boolean {
  return /^[A-Za-z0-9_-]+\/(?:\d{4}-\d{2}-\d{2}\/)?[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(value);
}

export function toStoragePath(value: string): string | null {
  if (isStoragePath(value)) return value;
  const match = value.match(
    new RegExp(`storage/v1/object/public/${BUCKET_NAME}/([^?]+)$`)
  );
  return match?.[1] && isStoragePath(match[1]) ? match[1] : null;
}

/** The stored image files of an entry. Read them before deleting it: the attachment rows go with the entry. */
export async function journalEntryImagePaths(supabase: ServerClient, entryId: string): Promise<string[]> {
  const { data } = await supabase.from('journal_attachments').select('url').eq('entry_id', entryId);
  return ((data ?? []) as { url: string }[]).flatMap(({ url }) => toStoragePath(url) ?? []);
}

/** Best effort, and only after the rows are gone: a failure leaves an unused file, never an entry without its image. */
export async function removeJournalImageFiles(supabase: ServerClient, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage.from(BUCKET_NAME).remove(paths).catch(() => null);
}
