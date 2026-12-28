'use server';

import { revalidatePath } from 'next/cache';
import { breakRows, sameBreakRows, validateBreakSnapshot, type BreakDaySnapshot } from '@/lib/break-undo';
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

const changedMessage = 'Your breaks have changed. Refresh and try again.';

function matchBreak(query: any, old: BreakRecord) {
  query = query.eq('start_date', old.start_date).eq('end_date', old.end_date);
  return old.label === null ? query.is('label', null) : query.eq('label', old.label);
}

const overlapMessage = 'This overlaps another break. Adjust the dates or edit the existing break.';

export async function listBreaks(): Promise<Result<UserBreak[]>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: actionError('Unauthorized') };
  try { return { data: await ownedBreaks(supabase, userId), error: null }; } catch (e) { return { data: null, error: actionError(e) }; }
}

export async function createBreak(input: BreakInput): Promise<Result<UserBreak>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: actionError('Unauthorized') };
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
  if (!userId) return { data: null, error: actionError('Unauthorized') };
  try {
    const valid = validateBreakInput(input);
    if (overlapsExisting(valid, await overlappingBreaks(supabase, userId, valid, id), id)) throw new Error(overlapMessage);
    const result = await supabase.from('user_breaks').update(valid).eq('id', id).eq('user_id', userId).select().maybeSingle();
    if (result.error) throw new Error(result.error.message);
    if (!result.data) throw new Error(changedMessage);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: actionError(e) }; }
}

export async function deleteBreak(id: string): Promise<{ error: Error | null }> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { error: actionError('Unauthorized') };
  const result = await supabase.from('user_breaks').delete().eq('id', id).eq('user_id', userId).select().maybeSingle();
  if (result.error) return { error: actionError(result.error.message) };
  if (!result.data) return { error: actionError(changedMessage) };
  revalidateBreakPages();
  return { error: null };
}

/**
 * Ends an active break as of yesterday; a break that starts today is removed. "Today" is always the
 * server's date in the profile time zone, never a client-supplied day.
 */
export async function endBreakToday(id: string): Promise<Result<UserBreak | null>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: actionError('Unauthorized') };
  try {
    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
    const today = dateKeyFromDate(new Date(), profile?.timezone ?? 'UTC');
    const { data: found, error: findError } = await supabase.from('user_breaks').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    if (findError) throw new Error(findError.message);
    const current = found as UserBreak | null;
    if (!current) throw new Error('Break not found.');
    if (today < current.start_date || today > current.end_date) throw new Error('This break is not active today.');
    if (current.start_date >= today) {
      const result = await matchBreak(supabase.from('user_breaks').delete().eq('id', id).eq('user_id', userId), current).select().maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new Error(changedMessage);
      revalidateBreakPages();
      return { data: null, error: null };
    }
    const result = await matchBreak(supabase.from('user_breaks').update({ end_date: addCalendarDays(today, -1) }).eq('id', id).eq('user_id', userId), current).select().maybeSingle();
    if (result.error) throw new Error(result.error.message);
    if (!result.data) throw new Error(changedMessage);
    revalidateBreakPages();
    return { data: result.data as UserBreak, error: null };
  } catch (e) { return { data: null, error: actionError(e) }; }
}

export interface BreakDayResult {
  snapshot: BreakDaySnapshot;
  /** False when the day was already in the requested state (no writes). */
  changed: boolean;
  /** Human summary for the UI, e.g. "Break now Nov 14 – Nov 15 and Nov 17". */
  summary: string;
}

/** Runs one write against the expected row; returns the stored insert or update. */
async function applyBreakDayOp(supabase: any, userId: string, op: BreakDayOp, old?: BreakRecord): Promise<UserBreak | null> {
  if (op.type === 'delete') {
    if (!old) throw new Error(changedMessage);
    const result = await matchBreak(supabase.from('user_breaks').delete().eq('id', op.id).eq('user_id', userId), old).select().maybeSingle();
    if (result.error) throw new Error(result.error.message);
    if (!result.data) throw new Error(changedMessage);
    return null;
  }
  const valid = validateBreakInput({ startDate: op.values.start_date, endDate: op.values.end_date, label: op.values.label });
  const ownId = op.type === 'update' ? op.id : undefined;
  if (op.checkOverlap) {
    const ignored = op.type === 'update' ? op.ignoreIds : [];
    const others = (await overlappingBreaks(supabase, userId, valid, ownId)).filter((item) => !ignored.includes(item.id));
    if (overlapsExisting(valid, others, ownId)) throw new Error(overlapMessage);
  }
  if (op.type === 'update' && !old) throw new Error(changedMessage);
  const result = op.type === 'update'
    ? await matchBreak(supabase.from('user_breaks').update(valid).eq('id', op.id).eq('user_id', userId), old!).select().maybeSingle()
    : await supabase.from('user_breaks').insert({ ...valid, user_id: userId }).select().single();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) throw new Error(changedMessage);
  return result.data as UserBreak;
}

/** Deletes a split's new tail, but only while another stored break still covers all its days. True when deleted. */
async function undoTail(supabase: any, userId: string, tail: UserBreak): Promise<boolean> {
  try {
    const others = await overlappingBreaks(supabase, userId, tail, tail.id);
    if (!others.some((item) => item.start_date <= tail.start_date && item.end_date >= tail.end_date)) return false;
    await applyBreakDayOp(supabase, userId, { type: 'delete', id: tail.id }, tail);
    return true;
  } catch { return false; }
}

/** Loads the owner's breaks around the day, plans the writes and applies them in order (no transaction). */
async function changeBreakDay(dateKey: string, planDay: (breaks: BreakRecord[], day: string) => BreakDayPlan): Promise<Result<BreakDayResult>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: actionError('Unauthorized') };
  let day: string;
  try { day = validateBreakDay(dateKey); } catch (e) { return { data: null, error: actionError(e) }; }
  let applied = 0;
  let tail: UserBreak | null = null;
  try {
    const around = await overlappingBreaks(supabase, userId, { start_date: addCalendarDays(day, -1), end_date: addCalendarDays(day, 1), label: null });
    const plan = planDay(around, day);
    const before = breakRows(around);
    const after = breakRows(around);
    for (const op of plan.ops) {
      const saved = await applyBreakDayOp(supabase, userId, op, op.type === 'insert' ? undefined : after.find((row) => row.id === op.id));
      tail = op.type === 'insert' ? saved : null;
      applied += 1;
      if (op.type === 'insert' && tail) after.push(...breakRows([tail]));
      else if (op.type !== 'insert') {
        const index = after.findIndex((row) => row.id === op.id);
        if (op.type === 'delete') after.splice(index, 1);
        else after[index] = breakRows([saved!])[0];
      }
    }
    return { data: { changed: plan.changed, summary: plan.summary, snapshot: { day, before, after } }, error: null };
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

/** Restores a single-day change while its saved neighbourhood still matches. */
export async function restoreBreakDay(input: unknown): Promise<Result<{ restored: boolean }>> {
  const { supabase, userId } = await currentUser();
  if (!userId) return { data: null, error: actionError('Unauthorized') };
  let snapshot: BreakDaySnapshot | undefined;
  const rollback: (() => Promise<void>)[] = [];
  let storedNeighbourhood: (() => Promise<UserBreak[]>) | undefined;
  let wrote = false;
  const stale = 'Your breaks have changed since. Undo is no longer available.';
  try {
    snapshot = validateBreakSnapshot(input);
    const { day, before, after } = snapshot;
    const all = await ownedBreaks(supabase, userId);
    const start = [addCalendarDays(day, -1), ...before.map((r) => r.start_date), ...after.map((r) => r.start_date)].sort()[0];
    const end = [addCalendarDays(day, 1), ...before.map((r) => r.end_date), ...after.map((r) => r.end_date)].sort().at(-1)!;
    const neighbourhood = all.filter((r) => r.start_date <= end && r.end_date >= start);
    storedNeighbourhood = async () => (await ownedBreaks(supabase, userId)).filter((r) => r.start_date <= end && r.end_date >= start);
    if (!sameBreakRows(neighbourhood, after) || before.some((r) => all.some((stored) => stored.id === r.id && !after.some((a) => a.id === stored.id)))) throw new Error(stale);
    const write = async (old: BreakRecord | undefined, next: BreakRecord | undefined) => {
      if (!old && next) {
        const result = await supabase.from('user_breaks').insert({ ...next, user_id: userId }).select().single();
        if (result.error) throw new Error(result.error.message);
        return;
      }
      if (!old) return;
      let query = next
        ? supabase.from('user_breaks').update({ start_date: next.start_date, end_date: next.end_date, label: next.label })
        : supabase.from('user_breaks').delete();
      query = query.eq('user_id', userId).eq('id', old.id).eq('start_date', old.start_date).eq('end_date', old.end_date);
      query = old.label === null ? query.is('label', null) : query.eq('label', old.label);
      const result = await query.select().maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new Error(stale);
    };
    // Restore missing originals first so a failed later write cannot lose their days.
    const operations: { old?: BreakRecord; next?: BreakRecord }[] = [
      ...before.filter((r) => !after.some((a) => a.id === r.id)).map((next) => ({ next })),
      ...before.flatMap((next) => {
        const old = after.find((a) => a.id === next.id);
        return old && !sameBreakRows([old], [next]) ? [{ old, next }] : [];
      }),
      ...after.filter((r) => !before.some((b) => b.id === r.id)).map((old) => ({ old })),
    ];
    for (const { old, next } of operations) {
      wrote = true;
      await write(old, next);
      rollback.push(async () => {
        if (next) {
          const removed = !old ? [next] : [
            ...(old.start_date > next.start_date ? [{ start_date: next.start_date, end_date: addCalendarDays(old.start_date, -1) }] : []),
            ...(old.end_date < next.end_date ? [{ start_date: addCalendarDays(old.end_date, 1), end_date: next.end_date }] : []),
          ];
          const stored = await ownedBreaks(supabase, userId);
          if (removed.some((range) => !stored.some((r) => r.id !== next.id && r.start_date <= range.start_date && r.end_date >= range.end_date))) throw new Error('Coverage cannot be confirmed.');
        }
        await write(next, old);
      });
    }
    return { data: { restored: true }, error: null };
  } catch (e) {
    const partial = 'Undo could only partly restore your breaks. Check your breaks in Settings.';
    if (!wrote || !snapshot || !storedNeighbourhood) return { data: null, error: actionError(e) };
    try {
      if (sameBreakRows(await storedNeighbourhood(), snapshot.before)) return { data: { restored: true }, error: null };
      for (const undo of rollback.reverse()) {
        try { await undo(); } catch { /* Keep rows whose coverage cannot be confirmed. */ }
      }
      const stored = await storedNeighbourhood();
      if (sameBreakRows(stored, snapshot.before)) return { data: { restored: true }, error: null };
      return { data: null, error: actionError(sameBreakRows(stored, snapshot.after) ? e : partial) };
    } catch { return { data: null, error: actionError(partial) }; }
  } finally {
    if (wrote && snapshot) {
      revalidateBreakPages();
      revalidatePath(`/day/${snapshot.day}`);
    }
  }
}
