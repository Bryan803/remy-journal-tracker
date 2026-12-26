'use server';

import { actionError } from '@/lib/action-error';
import { getClaimsClient } from '@/lib/auth/server-client';
import { revalidateViews } from '@/lib/revalidate-views';
import type { Quote } from '@/types/database';

interface QuoteInput {
  excerpt: string;
  author?: string | null;
  source?: string | null;
  isEnabled?: boolean;
}

function normalizeQuote(input: QuoteInput) {
  const excerpt = input.excerpt.trim();
  if (!excerpt || excerpt.length > 600) throw new Error('Quote excerpts must be between 1 and 600 characters.');
  return {
    excerpt,
    author: input.author?.trim() || null,
    source: input.source?.trim() || null,
    is_enabled: input.isEnabled ?? true,
  };
}

export async function getQuotes() {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const result = await supabase.from('quotes').select('*').eq('user_id', userId).order('updated_at', { ascending: false });
  return { data: (result.data ?? []) as Quote[], error: result.error };
}

export async function saveQuote(input: QuoteInput, id?: string) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  let payload;
  try { payload = normalizeQuote(input); } catch (validationError) { return { data: null, error: actionError(validationError) }; }
  const result = id
    ? await (supabase as any).from('quotes').update(payload).eq('id', id).eq('user_id', userId).select().single()
    : await (supabase as any).from('quotes').insert({ ...payload, user_id: userId }).select().single();
  if (!result.error) revalidateViews('quotes');
  return { data: result.data as Quote | null, error: result.error };
}

export async function setQuoteEnabled(id: string, isEnabled: boolean) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const result = await (supabase as any).from('quotes').update({ is_enabled: isEnabled }).eq('id', id).eq('user_id', userId).select().single();
  if (!result.error) revalidateViews('quotes');
  return { data: result.data as Quote | null, error: result.error };
}

export async function deleteQuote(id: string) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { error: new Error('Unauthorized') };
  const result = await supabase.from('quotes').delete().eq('id', id).eq('user_id', userId);
  if (!result.error) revalidateViews('quotes');
  return { error: result.error };
}
