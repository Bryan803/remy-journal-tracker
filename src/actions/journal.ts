'use server';

import { createClient } from '@/lib/supabase/server';
import type { Database } from '@/types/database';
import type { AttachmentType } from '@/types/database';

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
  data: JournalEntryRow[] | null;
  error: Error | null;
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
  content: string | null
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
  };

  const { data, error } = await (supabase as any)
    .from('journal_entries')
    .upsert(entryData, {
      onConflict: 'user_id,entry_date',
      ignoreDuplicates: false,
    })
    .select()
    .single();

  return { data, error };
}

export async function getJournalEntries(
  userId: string,
  limit: number = 30,
  offset: number = 0
): Promise<JournalEntriesResult> {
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
    .order('entry_date', { ascending: false })
    .range(offset, offset + limit - 1);

  return { data, error };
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
    .eq('id', id);

  return { error };
}

export async function addAttachment(
  entryId: string,
  type: AttachmentType,
  url: string,
  caption?: string
): Promise<AttachmentResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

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
    return { error: null };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error('Reorder failed'),
    };
  }
}
