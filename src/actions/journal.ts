'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidateViews } from '@/lib/revalidate-views';
import type { AttachmentType, Database, JournalListItem } from '@/types/database';

type JournalEntryInsert =
  Database['public']['Tables']['journal_entries']['Insert'];
type JournalEntryRow = Database['public']['Tables']['journal_entries']['Row'];
type JournalAttachmentInsert =
  Database['public']['Tables']['journal_attachments']['Insert'];
type JournalAttachmentRow =
  Database['public']['Tables']['journal_attachments']['Row'];

interface JournalEntryResult {
  data: JournalEntryRow | null;
  error: Error | null;
}

interface JournalEntriesResult {
  data: JournalListItem[] | null;
  error: Error | null;
}

export type JournalSort = 'newest' | 'oldest' | 'recently_edited';

export interface JournalEntriesQuery {
  search?: string;
  sort?: JournalSort;
}

interface AttachmentResult {
  data: JournalAttachmentRow | null;
  error: Error | null;
}

interface DeleteResult {
  error: Error | null;
}

export async function getJournalEntry(
  userId: string,
  date: string
): Promise<JournalEntryResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || user.id !== userId) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('journal_entries')
    .select('*')
    .eq('user_id', userId)
    .eq('entry_date', date)
    .maybeSingle();

  return { data, error };
}

export async function upsertJournalEntry(
  userId: string,
  date: string,
  content: string | null,
  isPrivate: boolean = false
): Promise<JournalEntryResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || user.id !== userId) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const entryData: JournalEntryInsert = {
    user_id: userId,
    entry_date: date,
    content_markdown: content,
    is_private: isPrivate,
  };

  const { data, error } = await (supabase as any)
    .from('journal_entries')
    .upsert(entryData, {
      onConflict: 'user_id,entry_date',
      ignoreDuplicates: false,
    })
    .select()
    .single();

  if (!error) revalidateViews('journal');
  return { data, error };
}

export async function getJournalEntries(
  userId: string,
  limit: number = 30,
  offset: number = 0,
  query: JournalEntriesQuery = {}
): Promise<JournalEntriesResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || user.id !== userId) {
    return { data: null, error: new Error('Unauthorized') };
  }

  let request = (supabase as any)
    .from('journal_entries')
    .select('*, journal_attachments(id)')
    .eq('user_id', userId)
    .eq('is_private', false);

  if (query.search?.trim()) {
    request = request.ilike('content_markdown', `%${query.search.trim()}%`);
  }

  const { data, error } = await request
    .order(query.sort === 'recently_edited' ? 'updated_at' : 'entry_date', {
      ascending: query.sort === 'oldest',
    })
    .range(offset, offset + limit - 1);

  return { data: data as JournalListItem[] | null, error };
}

export async function deleteJournalEntry(id: string): Promise<DeleteResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await supabase
    .from('journal_entries')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (!error) revalidateViews('journal');
  return { error };
}

export async function addAttachment(
  entryId: string,
  type: AttachmentType,
  url: string,
  caption?: string,
  metadata?: { original_filename: string; mime_type: string; file_size_bytes: number; entry_date: string }
): Promise<AttachmentResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  if (metadata && (typeof metadata.original_filename !== 'string' || metadata.original_filename.length > 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(metadata.mime_type) || !Number.isInteger(metadata.file_size_bytes) || metadata.file_size_bytes < 0 || metadata.file_size_bytes > 5 * 1024 * 1024 || !url.startsWith(`${user.id}/`))) return { data: null, error: new Error('Invalid attachment metadata') };
  const parent = await (supabase as any).from('journal_entries').select('entry_date').eq('id', entryId).eq('user_id', user.id).single();
  if (parent.error || !parent.data) return { data: null, error: parent.error ?? new Error('Entry not found') };

  const { data: existingAttachments } = await (supabase as any)
    .from('journal_attachments')
    .select('position')
    .eq('entry_id', entryId)
    .order('position', { ascending: false })
    .limit(1);

  const nextPosition =
    existingAttachments && existingAttachments.length > 0
      ? existingAttachments[0].position + 1
      : 0;

  const attachmentData: JournalAttachmentInsert = {
    ...(metadata ?? {}),
    entry_date: (parent.data as { entry_date: string }).entry_date,
    entry_id: entryId,
    type,
    url,
    caption: caption ?? null,
    position: nextPosition,
  };

  const { data, error } = await (supabase as any)
    .from('journal_attachments')
    .insert(attachmentData)
    .select()
    .single();

  if (!error) revalidateViews('journal');
  return { data, error };
}

export async function removeAttachment(
  attachmentId: string
): Promise<DeleteResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await supabase
    .from('journal_attachments')
    .delete()
    .eq('id', attachmentId);

  if (!error) revalidateViews('journal');
  return { error };
}

export async function reorderAttachments(
  entryId: string,
  attachmentIds: string[]
): Promise<DeleteResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  const updatePromises = attachmentIds.map((id, index) =>
    (supabase as any)
      .from('journal_attachments')
      .update({ position: index })
      .eq('id', id)
      .eq('entry_id', entryId)
  );

  try {
    await Promise.all(updatePromises);
    revalidateViews('journal');
    return { error: null };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error('Reorder failed'),
    };
  }
}
