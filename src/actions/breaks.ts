'use server';

import { revalidatePath } from 'next/cache';
import { actionError } from '@/lib/action-error';
import { addCalendarDays, dateKeyFromDate } from '@/lib/calendar-date';
import {
  overlapsExisting, planMarkDay, planUnmarkDay, validateBreakDay, validateBreakInput,
  type BreakDayOp, type BreakDayPlan, type BreakInput, type BreakRecord, type ValidBreak,
} from '@/lib/breaks';
import { getClaimsClient } from '@/lib/auth/server-client';
import type { UserBreak } from '@/types/database';

type Result<T> = { data: T | null; error: Error | null };

async function currentUser() {
  const { supabase, userId } = await getClaimsClient();
  return { supabase: supabase as any, userId };
}

function revalidateBreakPages() {
  for (const path of ['/', '/habits', '/settings/breaks', '/stats', '/planner', '/tasks', '/notes']) revalidatePath(path);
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
    .lte('start_date', range.end_date).gte('end_date', range.start_date)
    .order('start_date').order('id');
  if (ignoreId) query = query.neq('id', ignoreId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as UserBreak[];
}

const overlapMessage = 'This overlaps another break. Adjust the dates or edit the existing break.';

export async function listBreaks(): Promise<Result<UserBreak[]>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  try { return { data: await ownedBreaks(supabase, userId), error: null }; } catch (e) { return { data: null, error: actionError(e) }; }
}

export async function createBreak(input: BreakInput): Promise<Result<UserBreak>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  try {
    const valid = validateBreakInput(input);
    if (overlapsExisting(valid, await overlappingBreaks(supabase, userId, valid))) throw new Error(overlapMessage);
    const result = await supabase.from('user_breaks').insert({ ...valid, user_id: userId }).select().single();
    if (result.error) throw new Error(result.error.message);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: actionError(e) }; }
}

export async function updateBreak(id: string, input: BreakInput): Promise<Result<UserBreak>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  try {
    const valid = validateBreakInput(input);
    if (overlapsExisting(valid, await overlappingBreaks(supabase, userId, valid, id), id)) throw new Error(overlapMessage);
    const result = await supabase.from('user_breaks').update(valid).eq('id', id).eq('user_id', userId).select().single();
    if (result.error) throw new Error(result.error.message);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: actionError(e) }; }
}

export async function deleteBreak(id: string): Promise<{ error: Error | null }> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { error: new Error('Unauthorized') };
  const result = await supabase.from('user_breaks').delete().eq('id', id).eq('user_id', userId);
  if (result.error) return { error: actionError(result.error.message) };
  revalidateBreakPages();
  return { error: null };
}

/**
 * Ends an active break as of yesterday; a break that starts today is removed. "Today" is always the
 * server's date in the profile time zone, never a client-supplied day.
 */
export async function endBreakToday(id: string): Promise<Result<UserBreak | null>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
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
  } catch (e) { return { data: null, error: actionError(e) }; }
}

interface BreakDayResult {
  /** False when the day was already in the requested state (no writes). */
  changed: boolean;
  /** Human summary for the UI, e.g. "Break now Nov 14 – Nov 15 and Nov 17". */
  summary: string;
}

/** Runs one write; returns the new row for an insert. */
async function applyBreakDayOp(supabase: any, userId: string, op: BreakDayOp): Promise<UserBreak | null> {
  if (op.type === 'delete') {
    const result = await supabase.from('user_breaks').delete().eq('id', op.id).eq('user_id', userId);
    if (result.error) throw new Error(result.error.message);
    return null;
  }
  const valid = validateBreakInput({ startDate: op.values.start_date, endDate: op.values.end_date, label: op.values.label });
  const ownId = op.type === 'update' ? op.id : undefined;
  if (op.checkOverlap) {
    const ignored = op.type === 'update' ? op.ignoreIds : [];
    const others = (await overlappingBreaks(supabase, userId, valid, ownId)).filter((item) => !ignored.includes(item.id));
    if (overlapsExisting(valid, others, ownId)) throw new Error(overlapMessage);
  }
  const result = op.type === 'update'
    ? await supabase.from('user_breaks').update(valid).eq('id', op.id).eq('user_id', userId)
    : await supabase.from('user_breaks').insert({ ...valid, user_id: userId }).select().single();
  if (result.error) throw new Error(result.error.message);
  return op.type === 'insert' ? (result.data as UserBreak) : null;
}

/** Deletes a split's new tail, but only while another stored break still covers all its days. True when deleted. */
async function undoTail(supabase: any, userId: string, tail: UserBreak): Promise<boolean> {
  try {
    const others = await overlappingBreaks(supabase, userId, tail, tail.id);
    if (!others.some((item) => item.start_date <= tail.start_date && item.end_date >= tail.end_date)) return false;
    await applyBreakDayOp(supabase, userId, { type: 'delete', id: tail.id });
    return true;
  } catch { return false; }
}

/** Loads the owner's breaks around the day, plans the writes and applies them in order (no transaction). */
async function changeBreakDay(dateKey: string, planDay: (breaks: BreakRecord[], day: string) => BreakDayPlan): Promise<Result<BreakDayResult>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  let day: string;
  try { day = validateBreakDay(dateKey); } catch (e) { return { data: null, error: actionError(e) }; }
  let applied = 0;
  let tail: UserBreak | null = null;
  try {
    const around = await overlappingBreaks(supabase, userId, { start_date: addCalendarDays(day, -1), end_date: addCalendarDays(day, 1), label: null });
    const plan = planDay(around, day);
    for (const op of plan.ops) {
      tail = await applyBreakDayOp(supabase, userId, op);
      applied += 1;
    }
    return { data: { changed: plan.changed, summary: plan.summary }, error: null };
  } catch (e) {
    // Failed right after adding a split's tail: the original break is still whole, so take the tail back.
    if (tail && await undoTail(supabase, userId, tail)) applied -= 1;
    const message = (e as Error).message;
    return { data: null, error: actionError(applied > 0 ? `Only part of the change was saved (${message}). Check your breaks in Settings.` : e) };
  } finally {
    if (applied > 0) {
      revalidateBreakPages();
      revalidatePath(`/day/${day}`);
    }
  }
}

/** Puts one day on break: extends or merges adjacent breaks, else creates a 1-day break. Idempotent. */
export async function markBreakDay(dateKey: string): Promise<Result<BreakDayResult>> {
  return changeBreakDay(dateKey, planMarkDay);
}

/** Takes one day off break: deletes, trims or splits the covering break. Idempotent. */
export async function unmarkBreakDay(dateKey: string): Promise<Result<BreakDayResult>> {
  return changeBreakDay(dateKey, planUnmarkDay);
}
