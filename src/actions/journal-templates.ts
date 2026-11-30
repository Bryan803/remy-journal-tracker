'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidateViews } from '@/lib/revalidate-views';
import type { JournalTemplate } from '@/types/database';

export interface JournalTemplateInput {
  name: string;
  description?: string | null;
  content: string;
  isFavorite?: boolean;
  isDefault?: boolean;
}

type TemplateResult = { data: JournalTemplate | null; error: Error | null };
type TemplatesResult = { data: JournalTemplate[]; error: Error | null };
type ActionResult = { error: Error | null };

function validateTemplate(input: JournalTemplateInput): JournalTemplateInput | Error {
  const name = input.name.trim();
  if (!name) return new Error('Give this template a name.');
  if (name.length > 120) return new Error('Template names can be at most 120 characters.');
  if (input.content.length > 50_000) return new Error('Template content can be at most 50,000 characters.');
  return { ...input, name, description: input.description?.trim() || null };
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  return { supabase, userId: error ? undefined : userId };
}

export async function getJournalTemplates(): Promise<TemplatesResult> {
  const { supabase, userId } = await authenticatedClient();
  if (!userId) return { data: [], error: new Error('Unauthorized') };
  const { data, error } = await (supabase as any)
    .from('journal_templates')
    .select('*')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('is_favorite', { ascending: false })
    .order('updated_at', { ascending: false });
  return { data: (data ?? []) as JournalTemplate[], error };
}

export async function createJournalTemplate(input: JournalTemplateInput): Promise<TemplateResult> {
  const validated = validateTemplate(input);
  if (validated instanceof Error) return { data: null, error: validated };
  const { supabase, userId } = await authenticatedClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const { data, error } = await (supabase as any)
    .from('journal_templates')
    .insert({ user_id: userId, name: validated.name, description: validated.description, content: validated.content, is_favorite: Boolean(validated.isFavorite), is_default: Boolean(validated.isDefault) })
    .select()
    .single();
  if (!error) revalidateViews('journalTemplates');
  return { data: data as JournalTemplate | null, error };
}

export async function updateJournalTemplate(id: string, input: JournalTemplateInput): Promise<TemplateResult> {
  const validated = validateTemplate(input);
  if (validated instanceof Error) return { data: null, error: validated };
  const { supabase, userId } = await authenticatedClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const { data, error } = await (supabase as any)
    .from('journal_templates')
    .update({ name: validated.name, description: validated.description, content: validated.content, is_favorite: Boolean(validated.isFavorite), is_default: Boolean(validated.isDefault) })
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .maybeSingle();
  if (!error && !data) return { data: null, error: new Error('Template not found.') };
  if (!error) revalidateViews('journalTemplates');
  return { data: data as JournalTemplate | null, error };
}

export async function deleteJournalTemplate(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticatedClient();
  if (!userId) return { error: new Error('Unauthorized') };
  const { error } = await (supabase as any).from('journal_templates').delete().eq('id', id).eq('user_id', userId);
  if (!error) revalidateViews('journalTemplates');
  return { error };
}
