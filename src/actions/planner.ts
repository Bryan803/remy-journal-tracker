'use server';

import { revalidatePath } from 'next/cache';
import { loadPlannerPreferencesForUser, loadProfileForUser } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { addCalendarDays, startOfCalendarWeek } from '@/lib/calendar-date';
import { planPlannerAutoResolve } from '@/lib/planner/auto-resolve';
import { plannerBlockDoneCheck } from '@/lib/planner/block-status';
import { findDraftConflicts } from '@/lib/planner/conflicts';
import type { PlannerFreeSlot } from '@/lib/planner/free-slots';
import { assertPlannerWeek, loadPlannerWeekForUser, loadUpcomingPlannerReminderCuesForUser, type PlannerReadContext } from '@/lib/planner/load-week';
import { expandPlannerRecurrence } from '@/lib/planner/recurrence';
import {
  PLANNER_COLOR_TOKENS,
  optionalText,
  requireText,
  validateDate,
  validateDurationMinutes,
  validateLogFields,
  validateLogValues,
  validateRecurrence,
  validateReminderOffsets,
  validateTime,
} from '@/lib/planner/validation';
import { isPrivacyUnlocked } from '@/lib/privacy';
import type { Habit } from '@/types/database';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerEvent,
  PlannerLogField,
  PlannerLogTemplate,
  PlannerLogValue,
  PlannerLogWeekdayDefault,
  PlannerOccurrence,
  PlannerRecurrenceRule,
  PlannerWeekData,
} from '@/types/planner';

export interface PlannerActionResult<T = null> {
  data: T | null;
  error: string | null;
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (error || !userId) throw new Error('Unauthorized');
  return { supabase, userId };
}

function failure<T>(error: unknown): PlannerActionResult<T> {
  return { data: null, error: error instanceof Error ? error.message : 'Something went wrong.' };
}

// The repository's hand-maintained Database shape predates generated JSON column
// metadata. Keep writes at this boundary until the next CLI type regeneration.
function plannerWriteClient(supabase: Awaited<ReturnType<typeof createClient>>) {
  return supabase as any;
}

function plannerRefresh() {
  revalidatePath('/planner');
  revalidatePath('/');
}

/** Profile time zone and privacy state for an already verified subject. */
async function readContextFor(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<PlannerReadContext> {
  const [includePrivate, { data: profileData }] = await Promise.all([
    isPrivacyUnlocked(), loadProfileForUser(supabase, userId),
  ]);
  return { supabase, userId, timeZone: profileData?.timezone ?? 'UTC', includePrivate };
}

/** Verified subject, profile time zone and privacy state for a client-callable planner read. */
async function plannerReadContext(): Promise<PlannerReadContext> {
  const { supabase, userId } = await authenticatedClient();
  return readContextFor(supabase, userId);
}

export async function loadPlannerWeek(startDateKey: string, selectedDateKey: string): Promise<PlannerWeekData> {
  assertPlannerWeek(startDateKey, selectedDateKey);
  return loadPlannerWeekForUser(await plannerReadContext(), startDateKey, selectedDateKey);
}

export async function loadUpcomingPlannerReminderCues(nowIso?: string) {
  const context = await plannerReadContext();
  return loadUpcomingPlannerReminderCuesForUser(context, nowIso ? new Date(nowIso) : new Date());
}

export async function prefetchPlannerWeek(startDateKey: string, selectedDateKey: string) {
  return loadPlannerWeek(startDateKey, selectedDateKey);
}

export interface PlannerCalendarInput {
  name: string;
  colorToken: PlannerCalendar['color_token'];
  isDefault?: boolean;
  isVisible?: boolean;
  isPrivate?: boolean;
  position?: number;
}

function validateCalendarInput(input: PlannerCalendarInput) {
  if (!PLANNER_COLOR_TOKENS.includes(input.colorToken)) throw new Error('Choose an approved calendar color.');
  const position = Math.max(0, Math.min(9999, Math.floor(input.position ?? 0)));
  return { name: requireText(input.name, 'Calendar name', 80), color_token: input.colorToken, position, is_default: Boolean(input.isDefault), is_visible: input.isVisible !== false, is_private: Boolean(input.isPrivate) };
}

export async function createPlannerCalendar(input: PlannerCalendarInput): Promise<PlannerActionResult<PlannerCalendar>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const validated = validateCalendarInput(input);
    const { count } = await supabase.from('planner_calendars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (!count) validated.is_default = true;
    const { data, error } = await plannerWriteClient(supabase).from('planner_calendars').insert({ user_id: userId, ...validated }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerCalendar, error: null };
  } catch (error) { return failure(error); }
}

export async function updatePlannerCalendar(id: string, input: PlannerCalendarInput): Promise<PlannerActionResult<PlannerCalendar>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { data, error } = await plannerWriteClient(supabase).from('planner_calendars').update(validateCalendarInput(input)).eq('id', id).eq('user_id', userId).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerCalendar, error: null };
  } catch (error) { return failure(error); }
}

export async function setPlannerCalendarVisibility(id: string, isVisible: boolean): Promise<PlannerActionResult<PlannerCalendar>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { data, error } = await plannerWriteClient(supabase).from('planner_calendars').update({ is_visible: isVisible }).eq('id', id).eq('user_id', userId).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerCalendar, error: null };
  } catch (error) { return failure(error); }
}

export async function deletePlannerCalendar(id: string): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { count } = await supabase.from('planner_calendars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if ((count ?? 0) <= 1) throw new Error('Keep at least one calendar.');
    const { error } = await supabase.from('planner_calendars').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    plannerRefresh();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}

export interface PlannerEventInput {
  title: string;
  calendarId: string;
  isAllDay: boolean;
  startDate: string;
  startTime?: string | null;
  durationMinutes?: number | null;
  allDayDurationDays?: number;
  location?: string | null;
  notes?: string | null;
  recurrence?: PlannerRecurrenceRule | null;
  reminderOffsets?: number[];
}

function validateEventInput(input: PlannerEventInput) {
  const startDate = validateDate(input.startDate);
  const recurrence = validateRecurrence(input.recurrence);
  if (recurrence) expandPlannerRecurrence(startDate, recurrence, startDate, startDate);
  const duration = input.isAllDay ? null : validateDurationMinutes(input.durationMinutes ?? 60, 2880);
  const allDayDuration = input.isAllDay ? Number(input.allDayDurationDays ?? 1) : 1;
  if (!Number.isInteger(allDayDuration) || allDayDuration < 1 || allDayDuration > 366) throw new Error('All-day duration must be between 1 and 366 days.');
  return {
    calendar_id: input.calendarId,
    title: requireText(input.title, 'Event title', 200),
    is_all_day: input.isAllDay,
    start_date: startDate,
    start_time: input.isAllDay ? null : validateTime(input.startTime),
    duration_minutes: duration,
    all_day_duration_days: allDayDuration,
    location: optionalText(input.location, 'Location', 500),
    notes: optionalText(input.notes, 'Notes', 10000),
    recurrence,
    recurrence_until: recurrence?.until ?? (recurrence ? null : startDate),
    reminder_offsets: validateReminderOffsets(input.reminderOffsets ?? []),
  };
}

async function requireCalendarOwner(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, calendarId: string) {
  const { data, error } = await supabase.from('planner_calendars').select('id').eq('id', calendarId).eq('user_id', userId).maybeSingle();
  if (error || !data) throw new Error('Calendar not found.');
}

export async function createPlannerEvent(input: PlannerEventInput): Promise<PlannerActionResult<PlannerEvent>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const validated = validateEventInput(input);
    await requireCalendarOwner(supabase, userId, validated.calendar_id);
    const { data, error } = await plannerWriteClient(supabase).from('planner_events').insert({ user_id: userId, ...validated }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerEvent, error: null };
  } catch (error) { return failure(error); }
}

export type PlannerSeriesScope = 'occurrence' | 'following' | 'series';

export async function updatePlannerEvent(id: string, input: PlannerEventInput, scope: PlannerSeriesScope = 'series', occurrenceDate?: string): Promise<PlannerActionResult<PlannerEvent>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { data: currentData, error: currentError } = await supabase.from('planner_events').select('*').eq('id', id).eq('user_id', userId).single();
    if (currentError || !currentData) throw new Error('Event not found.');
    const current = currentData as PlannerEvent;
    const validated = validateEventInput(input);
    await requireCalendarOwner(supabase, userId, validated.calendar_id);
    const patternChanged = JSON.stringify(current.recurrence) !== JSON.stringify(validated.recurrence);
    if (!current.recurrence || scope === 'series') {
      const { data, error } = await plannerWriteClient(supabase).from('planner_events').update(validated).eq('id', id).eq('user_id', userId).select().single();
      if (error) throw error;
      if (patternChanged) await supabase.from('planner_event_exceptions').delete().eq('event_id', id).gte('original_date', occurrenceDate ?? current.start_date);
      plannerRefresh();
      return { data: data as PlannerEvent, error: null };
    }
    const dateKey = validateDate(occurrenceDate);
    if (scope === 'occurrence') {
      const override = {
        title: validated.title, start_date: validated.start_date, start_time: validated.start_time,
        duration_minutes: validated.duration_minutes, all_day_duration_days: validated.all_day_duration_days,
        location: validated.location, notes: validated.notes,
      };
      const { error } = await plannerWriteClient(supabase).from('planner_event_exceptions').upsert({
        user_id: userId, event_id: id, original_date: dateKey, is_cancelled: false,
        override_data: override, moved_date: validated.start_date === dateKey ? null : validated.start_date,
      }, { onConflict: 'event_id,original_date' });
      if (error) throw error;
      plannerRefresh();
      return { data: { ...current, ...validated } as PlannerEvent, error: null };
    }
    const oldUntil = addCalendarDays(dateKey, -1);
    const { error: oldError } = await plannerWriteClient(supabase).from('planner_events').update({ recurrence_until: oldUntil }).eq('id', id).eq('user_id', userId);
    if (oldError) throw oldError;
    const { data: nextData, error: nextError } = await plannerWriteClient(supabase).from('planner_events').insert({ user_id: userId, ...validated, start_date: dateKey }).select().single();
    if (nextError || !nextData) {
      await plannerWriteClient(supabase).from('planner_events').update({ recurrence_until: current.recurrence_until }).eq('id', id).eq('user_id', userId);
      throw nextError ?? new Error('Could not split the series.');
    }
    let exceptionError = null;
    if (patternChanged) {
      const result = await supabase.from('planner_event_exceptions').delete().eq('event_id', id).gte('original_date', dateKey);
      exceptionError = result.error;
    } else {
      const result = await plannerWriteClient(supabase).from('planner_event_exceptions').update({ event_id: nextData.id }).eq('event_id', id).gte('original_date', dateKey);
      exceptionError = result.error;
    }
    if (exceptionError) {
      await supabase.from('planner_events').delete().eq('id', nextData.id).eq('user_id', userId);
      await plannerWriteClient(supabase).from('planner_events').update({ recurrence_until: current.recurrence_until }).eq('id', id).eq('user_id', userId);
      throw exceptionError;
    }
    plannerRefresh();
    return { data: nextData as PlannerEvent, error: null };
  } catch (error) { return failure(error); }
}

export async function deletePlannerEvent(id: string, scope: PlannerSeriesScope = 'series', occurrenceDate?: string): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { data } = await supabase.from('planner_events').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    const event = data as PlannerEvent | null;
    if (!event) throw new Error('Event not found.');
    if (!event.recurrence || scope === 'series') {
      const { error } = await supabase.from('planner_events').delete().eq('id', id).eq('user_id', userId);
      if (error) throw error;
    } else {
      const dateKey = validateDate(occurrenceDate);
      if (scope === 'occurrence') {
        const { error } = await plannerWriteClient(supabase).from('planner_event_exceptions').upsert({ user_id: userId, event_id: id, original_date: dateKey, is_cancelled: true, override_data: null, moved_date: null }, { onConflict: 'event_id,original_date' });
        if (error) throw error;
      } else {
        const { error } = await plannerWriteClient(supabase).from('planner_events').update({ recurrence_until: addCalendarDays(dateKey, -1) }).eq('id', id).eq('user_id', userId);
        if (error) throw error;
        await supabase.from('planner_event_exceptions').delete().eq('event_id', id).gte('original_date', dateKey);
      }
    }
    plannerRefresh();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}

export interface PlannerBlockInput {
  sourceType: 'task' | 'habit';
  sourceId: string;
  startDate: string;
  startTime: string;
  durationMinutes: number;
  reminderOffsets?: number[];
  quotaWeekdays?: number[];
}

function validateBlockInput(input: PlannerBlockInput) {
  const duration = validateDurationMinutes(input.durationMinutes, 1440);
  const quota = [...new Set(input.quotaWeekdays ?? [])].map(Number);
  if (quota.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Preferred weekdays are invalid.');
  return {
    source_type: input.sourceType,
    task_id: input.sourceType === 'task' ? input.sourceId : null,
    habit_id: input.sourceType === 'habit' ? input.sourceId : null,
    start_date: validateDate(input.startDate), start_time: validateTime(input.startTime)!, duration_minutes: duration,
    reminder_offsets: validateReminderOffsets(input.reminderOffsets ?? []), quota_weekdays: quota, is_enabled: true,
  };
}

function applyHabitQuota(block: ReturnType<typeof validateBlockInput>, habit: Pick<Habit, 'schedule_type' | 'schedule_config'>) {
  if (habit.schedule_type !== 'times_per_week') {
    block.quota_weekdays = [];
    return;
  }
  const quota = Math.max(1, Math.floor((habit.schedule_config as { times?: number }).times ?? 1));
  if (block.quota_weekdays.length !== quota) throw new Error(`Choose exactly ${quota} preferred weekday${quota === 1 ? '' : 's'}.`);
}

export async function createPlannerBlock(input: PlannerBlockInput): Promise<PlannerActionResult<PlannerBlock>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const validated = validateBlockInput(input);
    if (input.sourceType === 'task') {
      const { data: source } = await supabase.from('day_tasks').select('id').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
      if (!source) throw new Error('Task not found.');
    } else {
      const { data: source } = await supabase.from('habits').select('id,schedule_type,schedule_config').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
      if (!source) throw new Error('Habit not found.');
      applyHabitQuota(validated, source as Pick<Habit, 'schedule_type' | 'schedule_config'>);
    }
    const { data, error } = await plannerWriteClient(supabase).from('planner_blocks').insert({ user_id: userId, ...validated }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerBlock, error: null };
  } catch (error) { return failure(error); }
}

export async function updatePlannerBlock(id: string, input: PlannerBlockInput): Promise<PlannerActionResult<PlannerBlock>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const validated = validateBlockInput(input);
    if (input.sourceType === 'task') {
      const { data: source } = await supabase.from('day_tasks').select('id').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
      if (!source) throw new Error('Task not found.');
    } else {
      const { data: source } = await supabase.from('habits').select('id,schedule_type,schedule_config').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
      if (!source) throw new Error('Habit not found.');
      applyHabitQuota(validated, source as Pick<Habit, 'schedule_type' | 'schedule_config'>);
    }
    const { data, error } = await plannerWriteClient(supabase).from('planner_blocks').update(validated).eq('id', id).eq('user_id', userId).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerBlock, error: null };
  } catch (error) { return failure(error); }
}

export async function deletePlannerBlock(id: string): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { error } = await supabase.from('planner_blocks').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    plannerRefresh();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}

type PlannerBlockPlacement = Pick<PlannerBlock, 'id' | 'source_type' | 'start_time' | 'duration_minutes'>;

/**
 * Whether a block occurrence placed at `dateKey`/`startTime` for `durationMinutes` overlaps an event (Remy or external),
 * judged on fresh server data with the shared conflict rule. Private events always count, matching auto-resolve, so a
 * block placed on a hidden private event is pinned rather than moved away later; only a boolean leaves this function.
 * Any read failure counts as no clash: the move is then saved without a pin instead of failing.
 */
async function placementClashesWithEvent(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, block: PlannerBlockPlacement, originalDate: string, dateKey: string, startTime: string, durationMinutes: number) {
  try {
    const context = await readContextFor(supabase, userId);
    const week = await loadPlannerWeekForUser({ ...context, includePrivate: true }, startOfCalendarWeek(dateKey), dateKey);
    return findDraftConflicts({
      kind: block.source_type, dateKey, startTime, durationMinutes, excludeKey: `${block.source_type}:${block.id}:${originalDate}`,
    }, week.occurrences).length > 0;
  } catch {
    return false;
  }
}

/**
 * Writes one day's block exception (skip, move, re-time, resize). A placement that clashes with an event also pins the
 * occurrence (keep_in_place) so auto-resolve leaves it where the user put it. A pin is never cleared here: when the
 * placement does not clash, keep_in_place is left out of the upsert so an existing pin survives.
 */
export async function setPlannerBlockException(blockId: string, originalDate: string, input: { skipped?: boolean; movedDate?: string | null; startTime?: string | null; durationMinutes?: number | null }): Promise<PlannerActionResult<PlannerBlockException>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const dateKey = validateDate(originalDate);
    const movedDate = input.movedDate ? validateDate(input.movedDate) : null;
    const startTime = input.startTime ? validateTime(input.startTime) : null;
    const duration = input.durationMinutes == null ? null : validateDurationMinutes(input.durationMinutes, 1440);
    const { data: blockData, error: blockError } = await supabase.from('planner_blocks').select('id,source_type,start_time,duration_minutes').eq('id', blockId).eq('user_id', userId).maybeSingle();
    if (blockError) throw blockError;
    if (!blockData) throw new Error('Planner block not found.');
    const block = blockData as PlannerBlockPlacement;
    // Task sessions are deleted, never skipped: a skip record outside the bounded lateness reads would read as a
    // missed task and nudge "Late 60 days".
    if (input.skipped && block.source_type === 'task') throw new Error('Task blocks cannot be skipped; delete the session instead.');
    const placedStart = startTime ?? block.start_time;
    // The placement's effective day: the written moved_date, or the original day when none is written.
    const pin = !input.skipped && Boolean(placedStart) && await placementClashesWithEvent(
      supabase, userId, block, dateKey, movedDate ?? dateKey, placedStart, duration ?? block.duration_minutes,
    );
    const row = {
      user_id: userId, block_id: blockId, original_date: dateKey, is_skipped: Boolean(input.skipped), moved_date: movedDate, start_time: startTime, duration_minutes: duration,
      ...(pin ? { keep_in_place: true } : {}),
    };
    const { data, error } = await plannerWriteClient(supabase).from('planner_block_exceptions').upsert(row, { onConflict: 'block_id,original_date' }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerBlockException, error: null };
  } catch (error) { return failure(error); }
}

/** A block exception's stored values, as read before a change, so Undo can put them back. */
export interface PlannerBlockExceptionSnapshot {
  isSkipped: boolean;
  movedDate: string | null;
  startTime: string | null;
  durationMinutes: number | null;
  /** The stored keep_in_place. Leave it out only when unknown: the current pin is then kept as is. */
  keepInPlace?: boolean;
}

function exceptionSnapshot(row: PlannerBlockException): PlannerBlockExceptionSnapshot {
  return { isSkipped: row.is_skipped, movedDate: row.moved_date, startTime: row.start_time, durationMinutes: row.duration_minutes, keepInPlace: row.keep_in_place === true };
}

/**
 * Undo for a one-day block change: `previous = null` removes that day's exception (the occurrence had none), otherwise
 * the exception is written back with exactly the previous values. `keepInPlace` (Undo of an auto-resolve move) restores
 * the same way and pins the occurrence so auto-resolve does not move it again; with `previous = null` that leaves a
 * pin-only exception.
 */
export async function restorePlannerBlockException(blockId: string, originalDate: string, previous: PlannerBlockExceptionSnapshot | null, options: { keepInPlace?: boolean } = {}): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const dateKey = validateDate(originalDate);
    const pin = options?.keepInPlace === true;
    const keepInPlace = pin ? true : typeof previous?.keepInPlace === 'boolean' ? previous.keepInPlace : undefined;
    const row = previous
      ? {
        is_skipped: previous.isSkipped === true,
        moved_date: previous.movedDate ? validateDate(previous.movedDate) : null,
        start_time: previous.startTime ? validateTime(previous.startTime) : null,
        duration_minutes: previous.durationMinutes == null ? null : validateDurationMinutes(previous.durationMinutes, 1440),
        ...(keepInPlace === undefined ? {} : { keep_in_place: keepInPlace }),
      }
      : pin ? { is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true } : null;
    if (row && !row.is_skipped && !row.moved_date && !row.start_time && row.duration_minutes === null && !('keep_in_place' in row && row.keep_in_place)) throw new Error('Nothing to restore.');
    const { data: block, error: blockError } = await supabase.from('planner_blocks').select('id,source_type').eq('id', blockId).eq('user_id', userId).maybeSingle();
    if (blockError) throw blockError;
    if (!block) throw new Error('Planner block not found.');
    if (row?.is_skipped && (block as Pick<PlannerBlock, 'source_type'>).source_type === 'task') throw new Error('Task blocks cannot be skipped; delete the session instead.');
    const { error } = row
      ? await plannerWriteClient(supabase).from('planner_block_exceptions').upsert({ user_id: userId, block_id: blockId, original_date: dateKey, ...row }, { onConflict: 'block_id,original_date' })
      : await supabase.from('planner_block_exceptions').delete().eq('block_id', blockId).eq('original_date', dateKey).eq('user_id', userId);
    if (error) throw error;
    plannerRefresh();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}

export interface PlannerAutoResolveMove {
  blockId: string;
  /** The occurrence's original date (the exception key); pass it to Undo. */
  originalDate: string;
  occurrenceKey: string;
  title: string;
  kind: PlannerBlock['source_type'];
  from: PlannerFreeSlot;
  /** Same date as `from`: auto-resolve never moves across days. */
  to: PlannerFreeSlot;
  /** Titles of the events it clashed with; a private event is 'Busy' while the privacy lock is on. */
  because: string[];
  /** The exception before the move (null = none). Undo: restorePlannerBlockException(blockId, originalDate, previous, { keepInPlace: true }). */
  previous: PlannerBlockExceptionSnapshot | null;
}

export interface PlannerAutoResolveStuck {
  blockId: string;
  originalDate: string;
  occurrenceKey: string;
  title: string;
  kind: PlannerBlock['source_type'];
  /** Where it stays (still clashing). */
  at: PlannerFreeSlot;
  because: string[];
}

export interface PlannerAutoResolveResult {
  moved: PlannerAutoResolveMove[];
  /** "Couldn't move: no free time left today". Nothing was written for these. */
  couldNotMove: PlannerAutoResolveStuck[];
  /**
   * Present (true) when another writer changed an occurrence first (a lost compare-and-set): the pass stopped there,
   * because later moves were planned around the stale placement. `moved` and `couldNotMove` cover only the occurrences
   * processed before it; the rest were neither moved nor judged. Reload and run again to continue.
   */
  stoppedEarly?: true;
}

/**
 * Writes one auto-resolve move only if the occurrence's exception is still exactly what was read: insert-if-absent when
 * there was none, otherwise an update matching every read value (and still unpinned). Returns false when another writer
 * (a second tab, a drag, an Undo) changed it first, so the same occurrence is never moved twice.
 */
async function claimAutoMove(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, blockId: string, originalDate: string, previous: PlannerBlockException | undefined, startTime: string) {
  const table = plannerWriteClient(supabase).from('planner_block_exceptions');
  if (!previous) {
    const { data, error } = await table.upsert(
      { user_id: userId, block_id: blockId, original_date: originalDate, is_skipped: false, moved_date: null, start_time: startTime, duration_minutes: null, keep_in_place: false },
      { onConflict: 'block_id,original_date', ignoreDuplicates: true },
    ).select('id');
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  }
  let query = table.update({ start_time: startTime }).eq('id', previous.id).eq('user_id', userId).eq('is_skipped', false).eq('keep_in_place', false);
  for (const column of ['moved_date', 'start_time', 'duration_minutes'] as const) {
    query = previous[column] === null ? query.is(column, null) : query.eq(column, previous[column]);
  }
  const { data, error } = await query.select('id');
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/**
 * Opt-in auto-resolve (profile.planner_auto_resolve): moves task/habit block occurrences that clash with an event to the
 * next free slot on the same day, from now onward on today and the later days of the week. Recomputed from fresh server
 * data; pinned or done occurrences, past items, events and external items are never moved. Private items always count
 * (the result is the same locked or unlocked); while the privacy lock is on they are busy-only: private blocks are not
 * moved and private events are named 'Busy'. A block on the week's last day that runs past midnight is also checked
 * against the next day's events. Safe to call repeatedly or from two tabs at once: each write is a compare-and-set; a
 * lost one is not reported and stops the pass (stoppedEarly). A failed write stops the pass and returns the moves
 * already made together with the error.
 */
export async function autoResolvePlannerConflicts(weekStart: string, selectedDate: string): Promise<PlannerActionResult<PlannerAutoResolveResult>> {
  const result: PlannerAutoResolveResult = { moved: [], couldNotMove: [] };
  try {
    assertPlannerWeek(weekStart, selectedDate);
    const { supabase, userId } = await authenticatedClient();
    const { data: preferences } = await loadPlannerPreferencesForUser(supabase, userId);
    if (!preferences.autoResolve) return { data: result, error: null };
    const now = new Date();
    const context = await readContextFor(supabase, userId);
    // Private items are loaded whatever the lock state, so a block is never moved onto a hidden event.
    const fullContext = { ...context, includePrivate: true };
    const week = await loadPlannerWeekForUser(fullContext, weekStart, selectedDate);
    const occurrences = [...week.occurrences];
    if (occurrences.some((item) => (item.kind === 'task' || item.kind === 'habit') && item.endDateKey > week.endDateKey)) {
      // A block running past Sunday midnight can clash with the next Monday's events (outside the loaded week).
      const nextDay = addCalendarDays(week.endDateKey, 1);
      const known = new Set(occurrences.map((item) => item.occurrenceKey));
      const next = await loadPlannerWeekForUser(fullContext, nextDay, nextDay);
      occurrences.push(...next.occurrences.filter((item) => (item.kind === 'event' || item.kind === 'external') && item.dateKey === nextDay && !known.has(item.occurrenceKey)));
    }
    const isDone = plannerBlockDoneCheck(week);
    const sourceTypes = new Map(week.blocks.map((block) => [block.id, block.source_type]));
    const exceptions = new Map(week.blockExceptions.map((row) => [`${row.block_id}:${row.original_date}`, row]));
    const pinnedKeys = new Set(week.blockExceptions.filter((row) => row.keep_in_place === true && sourceTypes.has(row.block_id))
      .map((row) => `${sourceTypes.get(row.block_id)}:${row.block_id}:${row.original_date}`));
    const plan = planPlannerAutoResolve({
      occurrences, pinnedKeys, now, timeZone: context.timeZone,
      doneKeys: new Set(occurrences.filter(isDone).map((item) => item.occurrenceKey)),
      privateKeys: new Set(context.includePrivate ? [] : occurrences.filter((item) => item.isPrivate).map((item) => item.occurrenceKey)),
      workingHours: { start: preferences.workStart, end: preferences.workEnd }, rangeStart: week.startDateKey, rangeEnd: week.endDateKey,
    });
    const describe = (occurrence: PlannerOccurrence) => ({
      blockId: occurrence.sourceId,
      // Block occurrence ids are `${blockId}:${originalDate}`.
      originalDate: occurrence.id.slice(occurrence.sourceId.length + 1),
      occurrenceKey: occurrence.occurrenceKey,
      title: occurrence.title,
      kind: occurrence.kind as PlannerBlock['source_type'],
    });
    const stuck = plan.stuck.map(({ order, occurrence, because }) => ({
      order, item: { ...describe(occurrence), at: { dateKey: occurrence.dateKey, startTime: occurrence.startTime!.slice(0, 5) }, because },
    }));
    result.couldNotMove = stuck.map(({ item }) => item);
    try {
      for (const { order, occurrence, to, because } of plan.moves) {
        const item = describe(occurrence);
        const previous = exceptions.get(`${item.blockId}:${item.originalDate}`);
        if (!await claimAutoMove(supabase, userId, item.blockId, item.originalDate, previous, to.startTime)) {
          result.couldNotMove = stuck.filter((entry) => entry.order < order).map((entry) => entry.item);
          result.stoppedEarly = true;
          break;
        }
        result.moved.push({
          ...item, from: { dateKey: occurrence.dateKey, startTime: occurrence.startTime!.slice(0, 5) }, to, because,
          previous: previous ? exceptionSnapshot(previous) : null,
        });
      }
    } catch (error) {
      if (result.moved.length) plannerRefresh();
      return { data: result, error: error instanceof Error ? error.message : 'Something went wrong.' };
    }
    if (result.moved.length) plannerRefresh();
    return { data: result, error: null };
  } catch (error) { return failure(error); }
}

/**
 * The occurrences on `dateKey` (and items running into it from the day before), loaded with the same rules and privacy
 * filter as the Planner week. Used when a free-slot search needs a day outside the loaded week (e.g. Sunday's "tomorrow").
 */
export async function loadPlannerDayOccurrences(dateKey: string): Promise<PlannerActionResult<PlannerOccurrence[]>> {
  try {
    const day = validateDate(dateKey);
    const week = await loadPlannerWeekForUser(await plannerReadContext(), startOfCalendarWeek(day), day);
    return { data: week.occurrences.filter((item) => item.dateKey <= day && item.endDateKey >= day), error: null };
  } catch (error) { return failure(error); }
}

export async function loadPlannerSettings(): Promise<{ templates: PlannerLogTemplate[]; defaults: PlannerLogWeekdayDefault[] }> {
  const { supabase, userId } = await authenticatedClient();
  const [templates, defaults] = await Promise.all([
    supabase.from('planner_log_templates').select('*').eq('user_id', userId).order('name'),
    supabase.from('planner_log_weekday_defaults').select('*').eq('user_id', userId),
  ]);
  if (templates.error || defaults.error) throw templates.error ?? defaults.error;
  return { templates: (templates.data ?? []) as PlannerLogTemplate[], defaults: (defaults.data ?? []) as PlannerLogWeekdayDefault[] };
}

export async function savePlannerLogTemplate(id: string | null, name: string, fields: PlannerLogField[]): Promise<PlannerActionResult<PlannerLogTemplate>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const values = { name: requireText(name, 'Template name', 80), fields: validateLogFields(fields) };
    const result = id
      ? await plannerWriteClient(supabase).from('planner_log_templates').update(values).eq('id', id).eq('user_id', userId).select().single()
      : await plannerWriteClient(supabase).from('planner_log_templates').insert({ user_id: userId, ...values }).select().single();
    if (result.error) throw result.error;
    revalidatePath('/settings/planner'); plannerRefresh();
    return { data: result.data as PlannerLogTemplate, error: null };
  } catch (error) { return failure(error); }
}

export async function deletePlannerLogTemplate(id: string): Promise<PlannerActionResult> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const { count } = await supabase.from('planner_log_templates').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if ((count ?? 0) <= 1) throw new Error('Keep at least one daily-log template.');
    const { error } = await supabase.from('planner_log_templates').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    revalidatePath('/settings/planner'); plannerRefresh();
    return { data: null, error: null };
  } catch (error) { return failure(error); }
}

export async function setPlannerWeekdayDefault(weekday: number, templateId: string): Promise<PlannerActionResult<PlannerLogWeekdayDefault>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error('Weekday is invalid.');
    const { data, error } = await plannerWriteClient(supabase).from('planner_log_weekday_defaults').upsert({ user_id: userId, weekday, template_id: templateId }, { onConflict: 'user_id,weekday' }).select().single();
    if (error) throw error;
    revalidatePath('/settings/planner'); plannerRefresh();
    return { data: data as PlannerLogWeekdayDefault, error: null };
  } catch (error) { return failure(error); }
}

export async function startPlannerDayLog(dateKey: string, templateId: string): Promise<PlannerActionResult<PlannerDayLog>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    validateDate(dateKey);
    const { data: templateData } = await supabase.from('planner_log_templates').select('*').eq('id', templateId).eq('user_id', userId).maybeSingle();
    const template = templateData as PlannerLogTemplate | null;
    if (!template) throw new Error('Template not found.');
    const { data, error } = await plannerWriteClient(supabase).from('planner_day_logs').upsert({ user_id: userId, log_date: dateKey, template_id: template.id, template_name: template.name, template_snapshot: template.fields, values: {}, is_private: false }, { onConflict: 'user_id,log_date', ignoreDuplicates: true }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerDayLog, error: null };
  } catch (error) { return failure(error); }
}

export async function savePlannerDayLog(dateKey: string, values: Record<string, PlannerLogValue>, isPrivate: boolean): Promise<PlannerActionResult<PlannerDayLog>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    validateDate(dateKey);
    const { data: currentData } = await supabase.from('planner_day_logs').select('*').eq('user_id', userId).eq('log_date', dateKey).maybeSingle();
    const current = currentData as PlannerDayLog | null;
    if (!current) throw new Error('Start this daily log before saving.');
    const validatedValues = validateLogValues(validateLogFields(current.template_snapshot), values);
    const { data, error } = await plannerWriteClient(supabase).from('planner_day_logs').update({ values: validatedValues, is_private: isPrivate }).eq('id', current.id).eq('user_id', userId).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerDayLog, error: null };
  } catch (error) { return failure(error); }
}

export async function switchPlannerDayLogTemplate(dateKey: string, templateId: string): Promise<PlannerActionResult<PlannerDayLog>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    validateDate(dateKey);
    const { data: templateData } = await supabase.from('planner_log_templates').select('*').eq('id', templateId).eq('user_id', userId).maybeSingle();
    const template = templateData as PlannerLogTemplate | null;
    if (!template) throw new Error('Template not found.');
    const { data, error } = await plannerWriteClient(supabase).from('planner_day_logs').update({ template_id: template.id, template_name: template.name, template_snapshot: template.fields, values: {} }).eq('user_id', userId).eq('log_date', dateKey).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerDayLog, error: null };
  } catch (error) { return failure(error); }
}
