'use server';

import { revalidatePath } from 'next/cache';
import { addCalendarDays, dateKeyFromDate } from '@/lib/calendar-date';
import { overlapsExisting, validateBreakInput, type BreakInput, type ValidBreak } from '@/lib/breaks';
import { createClient } from '@/lib/supabase/server';
import type { UserBreak } from '@/types/database';

type Result<T> = { data: T | null; error: Error | null };

async function currentUser() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase: supabase as any, userId: claims?.claims.sub as string | undefined, error };
}

function revalidateBreakPages() {
  for (const path of ['/', '/settings/breaks', '/stats', '/planner']) revalidatePath(path);
  revalidatePath('/day/[date]', 'page');
  revalidatePath('/habits/[id]', 'page');
}

async function ownedBreaks(supabase: any, userId: string): Promise<UserBreak[]> {
  const { data, error } = await supabase.from('user_breaks').select('*').eq('user_id', userId).order('start_date', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as UserBreak[];
}

/** Only the owner's breaks that overlap `range` (other than `ignoreId`). */
async function overlappingBreaks(supabase: any, userId: string, range: ValidBreak, ignoreId?: string): Promise<UserBreak[]> {
  let query = supabase.from('user_breaks').select('*').eq('user_id', userId)
    .lte('start_date', range.end_date).gte('end_date', range.start_date);
  if (ignoreId) query = query.neq('id', ignoreId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as UserBreak[];
}

const overlapMessage = 'This overlaps another break. Adjust the dates or edit the existing break.';

export async function listBreaks(): Promise<Result<UserBreak[]>> {
  const { supabase, userId, error } = await currentUser();
  if (error || !userId) return { data: null, error: new Error('Unauthorized') };
  try { return { data: await ownedBreaks(supabase, userId), error: null }; } catch (e) { return { data: null, error: e as Error }; }
}

export async function createBreak(input: BreakInput): Promise<Result<UserBreak>> {
  const { supabase, userId, error } = await currentUser();
  if (error || !userId) return { data: null, error: new Error('Unauthorized') };
  try {
    const valid = validateBreakInput(input);
    if (overlapsExisting(valid, await overlappingBreaks(supabase, userId, valid))) throw new Error(overlapMessage);
    const result = await supabase.from('user_breaks').insert({ ...valid, user_id: userId }).select().single();
    if (result.error) throw new Error(result.error.message);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: e as Error }; }
}

export async function updateBreak(id: string, input: BreakInput): Promise<Result<UserBreak>> {
  const { supabase, userId, error } = await currentUser();
  if (error || !userId) return { data: null, error: new Error('Unauthorized') };
  try {
    const valid = validateBreakInput(input);
    if (overlapsExisting(valid, await overlappingBreaks(supabase, userId, valid, id), id)) throw new Error(overlapMessage);
    const result = await supabase.from('user_breaks').update(valid).eq('id', id).eq('user_id', userId).select().single();
    if (result.error) throw new Error(result.error.message);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: e as Error }; }
}

export async function deleteBreak(id: string): Promise<{ error: Error | null }> {
  const { supabase, userId, error } = await currentUser();
  if (error || !userId) return { error: new Error('Unauthorized') };
  const result = await supabase.from('user_breaks').delete().eq('id', id).eq('user_id', userId);
  if (result.error) return { error: new Error(result.error.message) };
  revalidateBreakPages();
  return { error: null };
}

/**
 * Ends an active break as of yesterday; a break that starts today is removed. "Today" is always the
 * server's date in the profile time zone, never a client-supplied day.
 */
export async function endBreakToday(id: string): Promise<Result<UserBreak | null>> {
  const { supabase, userId, error } = await currentUser();
  if (error || !userId) return { data: null, error: new Error('Unauthorized') };
  try {
    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
    const today = dateKeyFromDate(new Date(), profile?.timezone ?? 'UTC');
    const { data: found, error: findError } = await supabase.from('user_breaks').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    if (findError) throw new Error(findError.message);
    const current = found as UserBreak | null;
    if (!current) throw new Error('Break not found.');
    if (today < current.start_date || today > current.end_date) throw new Error('This break is not active today.');
    if (current.start_date >= today) {
      const result = await supabase.from('user_breaks').delete().eq('id', id).eq('user_id', userId);
      if (result.error) throw new Error(result.error.message);
      revalidateBreakPages();
      return { data: null, error: null };
    }
    const result = await supabase.from('user_breaks').update({ end_date: addCalendarDays(today, -1) }).eq('id', id).eq('user_id', userId).select().single();
    if (result.error) throw new Error(result.error.message);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: e as Error }; }
}
