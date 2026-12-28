'use server';

import { revalidatePath } from 'next/cache';
import { loadPlannerPreferencesForUser, loadProfileForUser } from '@/lib/auth/current';
import type { createClient } from '@/lib/supabase/server';
import { requireClaimsClient } from '@/lib/auth/server-client';
import { addCalendarDays, calendarDaysBetween, dateKeyFromTimestamp, startOfCalendarWeek } from '@/lib/calendar-date';
import { planPlannerAutoResolve } from '@/lib/planner/auto-resolve';
import { STALE_UNDO_ERROR } from '@/lib/planner/auto-resolve-notice';
import { plannerBlockDoneCheck } from '@/lib/planner/block-status';
import { findDraftConflicts } from '@/lib/planner/conflicts';
import type { PlannerFreeSlot } from '@/lib/planner/free-slots';
import { assertPlannerWeek, loadPlannerWeekForUser, loadUpcomingPlannerReminderCuesForUser, type PlannerReadContext } from '@/lib/planner/load-week';
import { expandPlannerRecurrence } from '@/lib/planner/recurrence';
import { weeklyQuotaOf } from '@/lib/habits/schedule-rules';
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
import { selectAllPages } from '@/lib/supabase/paging';
import type { Habit } from '@/types/database';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerEvent,
  PlannerEventException,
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

type Client = Awaited<ReturnType<typeof createClient>>;

function failure<T>(error: unknown): PlannerActionResult<T> {
  return { data: null, error: error instanceof Error ? error.message : 'Something went wrong.' };
}

// The repository's hand-maintained Database shape predates generated JSON column
// metadata. Keep writes at this boundary until the next CLI type regeneration.
function plannerWriteClient(supabase: Client) {
  return supabase as any;
}

function plannerRefresh() {
  revalidatePath('/planner');
  revalidatePath('/');
}

function settingsRefresh() {
  revalidatePath('/settings/planner'); plannerRefresh();
}

/** Runs a write for the verified subject, then refreshes the Planner views; any throw becomes a failure result. */
async function plannerMutation<T>(write: (supabase: Client, userId: string) => Promise<T>, refresh = plannerRefresh): Promise<PlannerActionResult<T>> {
  try {
    const { supabase, userId } = await requireClaimsClient();
    const data = await write(supabase, userId);
    refresh();
    return { data, error: null };
  } catch (error) { return failure(error); }
}

/** The written row of a Supabase result; throws its error. */
function written<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

/** Profile time zone and privacy state for an already verified subject. */
async function readContextFor(supabase: Client, userId: string): Promise<PlannerReadContext> {
  const [includePrivate, { data: profileData }] = await Promise.all([
    isPrivacyUnlocked(), loadProfileForUser(supabase, userId),
  ]);
  return { supabase, userId, timeZone: profileData?.timezone ?? 'UTC', includePrivate };
}

/** Verified subject, profile time zone and privacy state for a client-callable planner read. */
async function plannerReadContext(): Promise<PlannerReadContext> {
  const { supabase, userId } = await requireClaimsClient();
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
  return plannerMutation(async (supabase, userId) => {
    const validated = validateCalendarInput(input);
    const { count } = await supabase.from('planner_calendars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (!count) validated.is_default = true;
    return written<PlannerCalendar>(await plannerWriteClient(supabase).from('planner_calendars').insert({ user_id: userId, ...validated }).select().single());
  });
}

export async function updatePlannerCalendar(id: string, input: PlannerCalendarInput): Promise<PlannerActionResult<PlannerCalendar>> {
  return plannerMutation(async (supabase, userId) => written<PlannerCalendar>(
    await plannerWriteClient(supabase).from('planner_calendars').update(validateCalendarInput(input)).eq('id', id).eq('user_id', userId).select().single(),
  ));
}

export async function setPlannerCalendarVisibility(id: string, isVisible: boolean): Promise<PlannerActionResult<PlannerCalendar>> {
  return plannerMutation(async (supabase, userId) => written<PlannerCalendar>(
    await plannerWriteClient(supabase).from('planner_calendars').update({ is_visible: isVisible }).eq('id', id).eq('user_id', userId).select().single(),
  ));
}

export async function deletePlannerCalendar(id: string): Promise<PlannerActionResult> {
  return plannerMutation(async (supabase, userId) => {
    const { count } = await supabase.from('planner_calendars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if ((count ?? 0) <= 1) throw new Error('Keep at least one calendar.');
    written(await supabase.from('planner_calendars').delete().eq('id', id).eq('user_id', userId));
    return null;
  });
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

async function requireCalendarOwner(supabase: Client, userId: string, calendarId: string) {
  const { data, error } = await supabase.from('planner_calendars').select('id').eq('id', calendarId).eq('user_id', userId).maybeSingle();
  if (error || !data) throw new Error('Calendar not found.');
}

export async function createPlannerEvent(input: PlannerEventInput): Promise<PlannerActionResult<PlannerEvent>> {
  return plannerMutation(async (supabase, userId) => {
    const validated = validateEventInput(input);
    await requireCalendarOwner(supabase, userId, validated.calendar_id);
    return written<PlannerEvent>(await plannerWriteClient(supabase).from('planner_events').insert({ user_id: userId, ...validated }).select().single());
  });
}

export type PlannerSeriesScope = 'occurrence' | 'following' | 'series';

function requireScope(scope: PlannerSeriesScope) {
  if (!['occurrence', 'following', 'series'].includes(scope)) throw new Error('Choose which events to change.');
}

const RULE_KEYS = ['frequency', 'interval', 'byWeekday', 'byOrdinalWeekday', 'weekday', 'ordinal', 'byMonthDay', 'byMonth', 'bySetPosition', 'count', 'until', 'weekStart'];

/** Compares rules by value: the database returns the stored JSON with its keys in another order. */
function sameRecurrence(a: PlannerRecurrenceRule | null, b: PlannerRecurrenceRule | null) {
  const text = (rule: PlannerRecurrenceRule | null) => JSON.stringify(rule && { interval: 1, ...rule }, RULE_KEYS);
  return text(a) === text(b);
}

/** How many original occurrences (cancelled and moved ones included) the series has before `dateKey`. */
function occurrencesBefore({ start_date, recurrence }: PlannerEvent, dateKey: string) {
  return dateKey <= start_date ? 0 : expandPlannerRecurrence(start_date, recurrence, start_date, addCalendarDays(dateKey, -1)).length;
}

type ValidatedEvent = ReturnType<typeof validateEventInput>;

/** The values one occurrence can have of its own. */
function occurrenceOverride({ title, start_date, start_time, duration_minutes, all_day_duration_days, location, notes }: ValidatedEvent) {
  return { title, start_date, start_time, duration_minutes, all_day_duration_days, location, notes };
}

/** Rules with set days win over the date: moved to any other day, the edited occurrence would disappear. */
function requireRepeatDate(next: Pick<PlannerEvent, 'start_date' | 'recurrence'>, dateKey: string) {
  if (!expandPlannerRecurrence(next.start_date, next.recurrence, dateKey, dateKey).length) throw new Error('This event does not repeat on that date. Change the repeat settings too, or choose “This occurrence”.');
}

/** recurrence_until after an edit: a series ended early by a split or delete stays ended unless its end was changed. */
function editedSeriesEnd(current: PlannerEvent, next: ValidatedEvent, movedDays: number) {
  const { recurrence, recurrence_until: end } = current;
  if (!recurrence || !next.recurrence || !end || end === recurrence.until || recurrence.count !== next.recurrence.count || recurrence.until !== next.recurrence.until) return next.recurrence_until;
  const movedEnd = addCalendarDays(end, movedDays);
  return next.recurrence.until && next.recurrence.until < movedEnd ? next.recurrence.until : movedEnd;
}

/** Keeps exceptions on their occurrences when the start moves: they move along unless the dates still line up (a daily series). */
function moveExceptions(rows: PlannerEventException[], current: PlannerEvent, next: Pick<PlannerEvent, 'start_date' | 'recurrence'>, movedDays: number) {
  if (!movedDays || !rows.length) return rows;
  const last = rows.reduce((latest, row) => row.original_date > latest ? row.original_date : latest, next.start_date);
  const end = addCalendarDays(last, Math.abs(movedDays));
  const dates = new Set(expandPlannerRecurrence(current.start_date, current.recurrence, current.start_date, end));
  if (expandPlannerRecurrence(next.start_date, next.recurrence, next.start_date, end).some((dateKey) => dates.has(dateKey))) return rows;
  return rows.map((row) => {
    const original_date = addCalendarDays(row.original_date, movedDays);
    // An occurrence changed in place also stores its own day.
    const override_data = row.override_data?.start_date === row.original_date ? { ...row.override_data, start_date: original_date } : row.override_data;
    return { ...row, original_date, override_data };
  });
}

async function loadEventExceptions(supabase: Client, userId: string, eventId: string, fromDate?: string) {
  return written<PlannerEventException[]>(await selectAllPages<PlannerEventException>((from, to) => {
    const query = supabase.from('planner_event_exceptions').select('*').eq('event_id', eventId).eq('user_id', userId);
    return (fromDate ? query.gte('original_date', fromDate) : query).order('id').range(from, to);
  }));
}

/** Writes all rows in one statement, so either every exception moves or none does. */
async function saveEventExceptions(supabase: Client, rows: PlannerEventException[]) {
  if (rows.length) written(await plannerWriteClient(supabase).from('planner_event_exceptions').upsert(rows, { onConflict: 'id' }));
}

async function deleteEventExceptions(supabase: Client, userId: string, eventId: string, fromDate: string) {
  written(await supabase.from('planner_event_exceptions').delete().eq('event_id', eventId).eq('user_id', userId).gte('original_date', fromDate));
}

/** Puts a series back after a failed edit. The replacement goes last: deleting it earlier would delete the exceptions moved to it. */
async function undoSeriesEdit(supabase: Client, userId: string, current: PlannerEvent, exceptions: PlannerEventException[], replacementId?: string) {
  const { id, ...values } = current;
  try {
    await saveEventExceptions(supabase, exceptions);
    written(await plannerWriteClient(supabase).from('planner_events').update(values).eq('id', id).eq('user_id', userId));
    if (replacementId) written(await supabase.from('planner_events').delete().eq('id', replacementId).eq('user_id', userId));
  } catch {
    throw new Error('The change was only partly saved, so some events may show twice. Reload the Planner and check this series.');
  }
}

async function updateWholeEvent(supabase: Client, userId: string, current: PlannerEvent, validated: ValidatedEvent, occurrenceDate?: string) {
  const patternChanged = !sameRecurrence(current.recurrence, validated.recurrence);
  // The form holds the opened occurrence's date, so the series moves only by how far that occurrence was moved.
  let shownDate = current.start_date;
  if (current.recurrence && validated.recurrence && occurrenceDate) {
    const opened = written<Pick<PlannerEventException, 'moved_date'> | null>(await supabase.from('planner_event_exceptions').select('moved_date').eq('event_id', current.id).eq('user_id', userId).eq('original_date', occurrenceDate).maybeSingle());
    shownDate = opened?.moved_date ?? occurrenceDate;
  }
  const movedDays = calendarDaysBetween(shownDate, validated.start_date);
  const next = { ...validated, start_date: addCalendarDays(current.start_date, movedDays), recurrence_until: editedSeriesEnd(current, validated, movedDays) };
  if (movedDays && !patternChanged) requireRepeatDate(next, validated.start_date);
  const exceptions = current.recurrence && (patternChanged || movedDays) ? await loadEventExceptions(supabase, userId, current.id) : [];
  try {
    if (!patternChanged && movedDays) await saveEventExceptions(supabase, moveExceptions(exceptions, current, next, movedDays));
    const saved = written<PlannerEvent>(await plannerWriteClient(supabase).from('planner_events').update(next).eq('id', current.id).eq('user_id', userId).select().single());
    if (patternChanged && exceptions.length) await deleteEventExceptions(supabase, userId, current.id, validated.recurrence && occurrenceDate ? occurrenceDate : current.start_date);
    return saved;
  } catch (error) {
    if (exceptions.length) await undoSeriesEdit(supabase, userId, current, exceptions);
    throw error;
  }
}

/** Ends a series before `dateKey`, never later than where it already ends. */
async function endSeriesBefore(supabase: Client, userId: string, { id, recurrence_until: end }: PlannerEvent, dateKey: string) {
  const lastDay = addCalendarDays(dateKey, -1);
  written(await plannerWriteClient(supabase).from('planner_events').update({ recurrence_until: end && end < lastDay ? end : lastDay }).eq('id', id).eq('user_id', userId));
}

/**
 * Replaces the series from `dateKey` on. The old series is shortened only once its replacement holds the later exceptions,
 * so a failure in between leaves a duplicate at worst, never a gap.
 */
async function updateFollowingEvents(supabase: Client, userId: string, current: PlannerEvent, validated: ValidatedEvent, dateKey: string, earlier: number) {
  const samePattern = sameRecurrence(current.recurrence, validated.recurrence);
  const exceptions = await loadEventExceptions(supabase, userId, current.id, dateKey);
  // An occurrence already moved on its own keeps its day while the series keeps its pattern, unless another date was entered.
  const own = samePattern ? exceptions.find((row) => row.original_date === dateKey && row.moved_date === validated.start_date) : undefined;
  const startDate = own ? dateKey : validated.start_date;
  const movedDays = calendarDaysBetween(dateKey, startDate);
  const next = { ...validated, start_date: startDate, recurrence_until: editedSeriesEnd(current, validated, movedDays) };
  if (samePattern) requireRepeatDate(next, startDate);
  if (next.recurrence?.count && next.recurrence.count === current.recurrence?.count) {
    const count = next.recurrence.count - earlier;
    if (count < 1) throw new Error('This event is no longer part of the series. Reload the Planner and try again.');
    next.recurrence = { ...next.recurrence, count };
  }
  const replacement = written<PlannerEvent>(await plannerWriteClient(supabase).from('planner_events').insert({ user_id: userId, ...next }).select().single());
  try {
    if (samePattern) {
      // The edited occurrence itself now is the replacement's first one, so its own exception only stays to hold its day.
      const later = moveExceptions(exceptions.filter((row) => row.original_date > dateKey), current, next, movedDays);
      const carried = own ? [{ ...own, override_data: occurrenceOverride(validated) }, ...later] : later;
      await saveEventExceptions(supabase, carried.map((row) => ({ ...row, event_id: replacement.id })));
    }
    await endSeriesBefore(supabase, userId, current, dateKey);
    await deleteEventExceptions(supabase, userId, current.id, dateKey);
    return replacement;
  } catch (error) {
    await undoSeriesEdit(supabase, userId, current, exceptions, replacement.id);
    throw error;
  }
}

export async function updatePlannerEvent(id: string, input: PlannerEventInput, scope: PlannerSeriesScope = 'series', occurrenceDate?: string): Promise<PlannerActionResult<PlannerEvent>> {
  return plannerMutation(async (supabase, userId) => {
    requireScope(scope);
    const { data: currentData, error: currentError } = await supabase.from('planner_events').select('*').eq('id', id).eq('user_id', userId).single();
    if (currentError || !currentData) throw new Error('Event not found.');
    const current = currentData as PlannerEvent;
    const validated = validateEventInput(input);
    await requireCalendarOwner(supabase, userId, validated.calendar_id);
    if (!current.recurrence || scope === 'series') return updateWholeEvent(supabase, userId, current, validated, occurrenceDate ? validateDate(occurrenceDate) : undefined);
    const dateKey = validateDate(occurrenceDate);
    if (scope === 'occurrence') {
      if (!sameRecurrence(current.recurrence, validated.recurrence) || validated.is_all_day !== current.is_all_day || validated.calendar_id !== current.calendar_id
        || String(validated.reminder_offsets) !== String([...new Set(current.reminder_offsets)].sort((a, b) => a - b))) {
        throw new Error('Repeat, all-day, calendar and reminders belong to the whole series. Choose “Entire series” to change them.');
      }
      written(await plannerWriteClient(supabase).from('planner_event_exceptions').upsert({
        user_id: userId, event_id: id, original_date: dateKey, is_cancelled: false,
        override_data: occurrenceOverride(validated), moved_date: validated.start_date === dateKey ? null : validated.start_date,
      }, { onConflict: 'event_id,original_date' }));
      return { ...current, ...validated } as PlannerEvent;
    }
    const earlier = occurrencesBefore(current, dateKey);
    return earlier
      ? updateFollowingEvents(supabase, userId, current, validated, dateKey, earlier)
      : updateWholeEvent(supabase, userId, current, validated, dateKey);
  });
}

export async function deletePlannerEvent(id: string, scope: PlannerSeriesScope = 'series', occurrenceDate?: string): Promise<PlannerActionResult> {
  return plannerMutation(async (supabase, userId) => {
    requireScope(scope);
    const { data } = await supabase.from('planner_events').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    const event = data as PlannerEvent | null;
    if (!event) throw new Error('Event not found.');
    const dateKey = !event.recurrence || scope === 'series' ? null : validateDate(occurrenceDate);
    if (dateKey && scope === 'occurrence') {
      written(await plannerWriteClient(supabase).from('planner_event_exceptions').upsert({ user_id: userId, event_id: id, original_date: dateKey, is_cancelled: true, override_data: null, moved_date: null }, { onConflict: 'event_id,original_date' }));
    } else if (dateKey && occurrencesBefore(event, dateKey)) {
      await endSeriesBefore(supabase, userId, event, dateKey);
      await deleteEventExceptions(supabase, userId, id, dateKey);
    } else {
      written(await supabase.from('planner_events').delete().eq('id', id).eq('user_id', userId));
    }
    return null;
  });
}

export interface PlannerBlockInput {
  sourceType: 'task' | 'habit';
  sourceId: string;
  startDate: string;
  startTime: string;
  durationMinutes: number;
  reminderOffsets?: number[];
  quotaWeekdays?: number[];
  isAllDay?: boolean;
  isOneOff?: boolean;
}

function validateBlockInput(input: PlannerBlockInput) {
  if (input.isOneOff && input.sourceType !== 'habit') throw new Error('Only habit blocks can be just this day.');
  const duration = input.isAllDay ? 1440 : validateDurationMinutes(input.durationMinutes, 1440);
  const quota = input.isOneOff ? [] : [...new Set(input.quotaWeekdays ?? [])].map(Number);
  if (quota.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Preferred weekdays are invalid.');
  return {
    source_type: input.sourceType,
    task_id: input.sourceType === 'task' ? input.sourceId : null,
    habit_id: input.sourceType === 'habit' ? input.sourceId : null,
    start_date: validateDate(input.startDate), start_time: input.isAllDay ? '00:00' : validateTime(input.startTime)!, duration_minutes: duration,
    is_all_day: Boolean(input.isAllDay), is_one_off: Boolean(input.isOneOff),
    reminder_offsets: validateReminderOffsets(input.reminderOffsets ?? []), quota_weekdays: input.isOneOff ? [] : quota, is_enabled: true,
  };
}

function applyHabitQuota(block: ReturnType<typeof validateBlockInput>, habit: Pick<Habit, 'schedule_type' | 'schedule_config'>) {
  if (block.is_one_off || habit.schedule_type !== 'times_per_week') {
    block.quota_weekdays = [];
    return;
  }
  const quota = weeklyQuotaOf(habit);
  if (block.quota_weekdays.length !== quota) throw new Error(`Choose exactly ${quota} preferred weekday${quota === 1 ? '' : 's'}.`);
}

/** Validates a block input against its owned task or habit (a habit's weekly quota included). */
async function validatedBlock(supabase: Client, userId: string, input: PlannerBlockInput, previousStartDate?: string) {
  const validated = validateBlockInput(input);
  if (input.sourceType === 'task') {
    const { data: source } = await supabase.from('day_tasks').select('id').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
    if (!source) throw new Error('Task not found.');
  } else {
    const { data: sourceData } = await supabase.from('habits').select('*').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
    const source = sourceData as Habit | null;
    if (!source || source.is_active === false) throw new Error('Habit not found.');
    const context = await readContextFor(supabase, userId);
    if (source.is_private && !context.includePrivate) throw new Error('Unlock Private to plan this habit.');
    if (validated.start_date !== previousStartDate && source.created_at && validated.start_date < dateKeyFromTimestamp(source.created_at, context.timeZone)) throw new Error('Choose a date on or after the habit’s first day.');
    applyHabitQuota(validated, source as Pick<Habit, 'schedule_type' | 'schedule_config'>);
  }
  return validated;
}

export async function createPlannerBlock(input: PlannerBlockInput): Promise<PlannerActionResult<PlannerBlock>> {
  return plannerMutation(async (supabase, userId) => {
    const validated = await validatedBlock(supabase, userId, input);
    return written<PlannerBlock>(await plannerWriteClient(supabase).from('planner_blocks').insert({ user_id: userId, ...validated }).select().single());
  });
}

export async function updatePlannerBlock(id: string, input: PlannerBlockInput): Promise<PlannerActionResult<PlannerBlock>> {
  return plannerMutation(async (supabase, userId) => {
    const current = written<PlannerBlock | null>(await supabase.from('planner_blocks').select('*').eq('id', id).eq('user_id', userId).maybeSingle());
    if (!current) throw new Error('Planner block not found.');
    const validated = await validatedBlock(supabase, userId, input, current.habit_id === input.sourceId ? current.start_date : undefined);
    if (Boolean(current.is_one_off) !== validated.is_one_off) {
      const exceptions = written<PlannerBlockException[]>(await selectAllPages<PlannerBlockException>((from, to) => supabase.from('planner_block_exceptions').select('*').eq('user_id', userId).eq('block_id', id).order('id').range(from, to))) ?? [];
      // Readers, including reminders, must never see the new mode with old exceptions.
      try {
        written(await plannerWriteClient(supabase).from('planner_blocks').update({ is_enabled: false }).eq('id', id).eq('user_id', userId).select().single());
        written(await supabase.from('planner_block_exceptions').delete().eq('user_id', userId).eq('block_id', id));
        return written<PlannerBlock>(await plannerWriteClient(supabase).from('planner_blocks').update(validated).eq('id', id).eq('user_id', userId).select().single());
      } catch (error) {
        try {
          // Restore moves before enabling the original block; failed recovery leaves it disabled.
          written(await plannerWriteClient(supabase).from('planner_blocks').update({ is_enabled: false }).eq('id', id).eq('user_id', userId).select().single());
          if (exceptions.length) written(await plannerWriteClient(supabase).from('planner_block_exceptions').upsert(exceptions, { onConflict: 'block_id,original_date' }));
          written(await plannerWriteClient(supabase).from('planner_blocks').update(current).eq('id', id).eq('user_id', userId).select().single());
        } catch {
          plannerRefresh();
          throw new Error('The mode change could only be partly saved. The block may be disabled; check it before trying again.');
        }
        throw error;
      }
    }
    return written<PlannerBlock>(await plannerWriteClient(supabase).from('planner_blocks').update(validated).eq('id', id).eq('user_id', userId).select().single());
  });
}

export async function deletePlannerBlock(id: string): Promise<PlannerActionResult> {
  return plannerMutation(async (supabase, userId) => {
    written(await supabase.from('planner_blocks').delete().eq('id', id).eq('user_id', userId));
    return null;
  });
}

type PlannerBlockPlacement = Pick<PlannerBlock, 'id' | 'source_type' | 'start_time' | 'duration_minutes' | 'is_all_day' | 'is_one_off'>;

async function validateOneOffDate(supabase: Client, userId: string, block: PlannerBlock, date: string) {
  if (block.source_type !== 'habit') return;
  const { data, error } = await supabase.from('habits').select('created_at').eq('id', block.habit_id!).eq('user_id', userId).maybeSingle();
  const habit = data as Pick<Habit, 'created_at'> | null;
  if (error) throw error;
  if (!habit) throw new Error('Habit not found.');
  const context = await readContextFor(supabase, userId);
  if (habit.created_at && date < dateKeyFromTimestamp(habit.created_at, context.timeZone)) throw new Error('Choose a date on or after the habit’s first day.');
}

/** Pin failures must not turn an already saved placement into a failed move. */
async function pinOneOff(supabase: Client, userId: string, blockId: string, date: string, pin: boolean) {
  try {
    const rows = written<PlannerBlockException[]>(await supabase.from('planner_block_exceptions').select('*').eq('user_id', userId).eq('block_id', blockId)) ?? [];
    if (pin || rows.some((row) => row.keep_in_place)) {
      written(await plannerWriteClient(supabase).from('planner_block_exceptions').upsert({
        user_id: userId, block_id: blockId, original_date: date, keep_in_place: true,
        is_skipped: false, moved_date: null, start_time: null, duration_minutes: null,
      }, { onConflict: 'block_id,original_date' }));
    }
    for (const row of rows.filter((row) => row.original_date !== date)) {
      written(await supabase.from('planner_block_exceptions').delete().eq('user_id', userId).eq('block_id', blockId).eq('original_date', row.original_date));
    }
  } catch { /* The placement itself has already been saved. */ }
}

/**
 * Whether a block occurrence placed at `dateKey`/`startTime` for `durationMinutes` overlaps an event (Remy or external),
 * judged on fresh server data with the shared conflict rule. Private events always count, matching auto-resolve, so a
 * block placed on a hidden private event is pinned rather than moved away later; only a boolean leaves this function.
 * Any read failure counts as no clash: the move is then saved without a pin instead of failing.
 */
async function placementClashesWithEvent(supabase: Client, userId: string, block: PlannerBlockPlacement, originalDate: string, dateKey: string, startTime: string, durationMinutes: number) {
  try {
    const context = await readContextFor(supabase, userId);
    const week = await loadPlannerWeekForUser({ ...context, includePrivate: true }, startOfCalendarWeek(dateKey), dateKey);
    return findDraftConflicts({
      kind: block.source_type, dateKey, startTime, durationMinutes, isBreakDay: block.source_type === 'habit' && Boolean(week.breakDays?.includes(dateKey)), excludeKey: `${block.source_type}:${block.id}:${originalDate}`,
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
export async function setPlannerBlockException(blockId: string, originalDate: string, input: { skipped?: boolean; movedDate?: string | null; startTime?: string | null; durationMinutes?: number | null; isAllDay?: boolean }): Promise<PlannerActionResult<PlannerBlockException | null>> {
  return plannerMutation(async (supabase, userId) => {
    const dateKey = validateDate(originalDate);
    const movedDate = input.movedDate ? validateDate(input.movedDate) : null;
    const startTime = input.startTime ? validateTime(input.startTime) : null;
    const duration = input.durationMinutes == null ? null : validateDurationMinutes(input.durationMinutes, 1440);
    const { data: blockData, error: blockError } = await supabase.from('planner_blocks').select('*').eq('id', blockId).eq('user_id', userId).maybeSingle();
    if (blockError) throw blockError;
    if (!blockData) throw new Error('Planner block not found.');
    const block = blockData as PlannerBlock;
    if (block.is_one_off) {
      if (input.skipped) written(await supabase.from('planner_blocks').delete().eq('id', blockId).eq('user_id', userId));
      else {
        const date = movedDate ?? dateKey;
        await validateOneOffDate(supabase, userId, block, date);
        const pin = !block.is_all_day && await placementClashesWithEvent(supabase, userId, block, dateKey, date, startTime ?? block.start_time, duration ?? block.duration_minutes);
        written(await plannerWriteClient(supabase).from('planner_blocks').update({
        start_date: movedDate ?? dateKey,
        start_time: block.is_all_day ? '00:00' : startTime ?? block.start_time,
        duration_minutes: block.is_all_day ? 1440 : duration ?? block.duration_minutes,
      }).eq('id', blockId).eq('user_id', userId));
        await pinOneOff(supabase, userId, blockId, date, pin);
      }
      return null;
    }
    if ((input.isAllDay !== undefined && input.isAllDay !== Boolean(block.is_all_day)) || (block.is_all_day && ((startTime && startTime !== '00:00') || (duration !== null && duration !== 1440)))) throw new Error('Choose “All future times” to change all-day.');
    if (movedDate) await validateOneOffDate(supabase, userId, block, movedDate);
    // Task sessions are deleted, never skipped: a skip record outside the bounded lateness reads would read as a
    // missed task and nudge "Late 60 days".
    if (input.skipped && block.source_type === 'task') throw new Error('Task blocks cannot be skipped; delete the session instead.');
    const placedStart = startTime ?? block.start_time;
    // The placement's effective day: the written moved_date, or the original day when none is written.
    const pin = !block.is_all_day && !input.skipped && Boolean(placedStart) && await placementClashesWithEvent(
      supabase, userId, block, dateKey, movedDate ?? dateKey, placedStart, duration ?? block.duration_minutes,
    );
    const row = {
      user_id: userId, block_id: blockId, original_date: dateKey, is_skipped: Boolean(input.skipped), moved_date: movedDate, start_time: block.is_all_day ? null : startTime, duration_minutes: block.is_all_day ? null : duration,
      ...(pin ? { keep_in_place: true } : {}),
    };
    return written<PlannerBlockException>(await plannerWriteClient(supabase).from('planner_block_exceptions').upsert(row, { onConflict: 'block_id,original_date' }).select().single());
  });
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

function exceptionValues(snapshot: PlannerBlockExceptionSnapshot) {
  return {
    is_skipped: snapshot.isSkipped === true,
    moved_date: snapshot.movedDate ? validateDate(snapshot.movedDate) : null,
    start_time: snapshot.startTime ? validateTime(snapshot.startTime) : null,
    duration_minutes: snapshot.durationMinutes == null ? null : validateDurationMinutes(snapshot.durationMinutes, 1440),
    ...(typeof snapshot.keepInPlace === 'boolean' ? { keep_in_place: snapshot.keepInPlace } : {}),
  };
}

/** Limits a write to rows still holding these values (SQL never matches null with `=`). */
function whereStillStored(query: any, values: Record<string, unknown>) {
  return Object.entries(values).reduce((filtered, [column, value]) => value === null ? filtered.is(column, null) : filtered.eq(column, value), query);
}

/**
 * Undo for a one-day block change: `previous = null` removes that day's exception (the occurrence had none), otherwise
 * the exception is written back with exactly the previous values. `keepInPlace` (Undo of an auto-resolve move) restores
 * the same way and pins the occurrence so auto-resolve does not move it again; with `previous = null` that leaves a
 * pin-only exception. `expected` is the state the undone change left (null = no exception): when given, nothing is
 * written unless that is still what is stored.
 */
export async function restorePlannerBlockException(blockId: string, originalDate: string, previous: PlannerBlockExceptionSnapshot | null, options: { keepInPlace?: boolean; expected?: PlannerBlockExceptionSnapshot | null } = {}): Promise<PlannerActionResult> {
  return plannerMutation(async (supabase, userId) => {
    const dateKey = validateDate(originalDate);
    const pin = options?.keepInPlace === true;
    const expected = options?.expected;
    const expectedValues = expected ? exceptionValues(expected) : null;
    const row = previous
      ? { ...exceptionValues(previous), ...(pin ? { keep_in_place: true } : {}) }
      : pin ? { is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true } : null;
    if (row && !row.is_skipped && !row.moved_date && !row.start_time && row.duration_minutes === null && !('keep_in_place' in row && row.keep_in_place)) throw new Error('Nothing to restore.');
    const { data: blockData, error: blockError } = await supabase.from('planner_blocks').select('*').eq('id', blockId).eq('user_id', userId).maybeSingle();
    const block = blockData as PlannerBlock | null;
    if (blockError) throw blockError;
    if (!block) throw new Error('Planner block not found.');
    if (block.is_one_off) {
      if (!previous?.movedDate || (!block.is_all_day && (!previous.startTime || previous.durationMinutes == null))) throw new Error('The full previous block placement is required to undo this move.');
      const values = { start_date: previous.movedDate ?? dateKey, start_time: previous.startTime ?? block.start_time, duration_minutes: previous.durationMinutes ?? block.duration_minutes };
      await validateOneOffDate(supabase, userId, block, values.start_date);
      const query = plannerWriteClient(supabase).from('planner_blocks').update(values);
      const restored = written<unknown[]>(await whereStillStored(query, {
        id: blockId, user_id: userId,
        ...(expected ? { start_date: expected.movedDate ?? dateKey, start_time: expected.startTime ?? block.start_time, duration_minutes: expected.durationMinutes ?? block.duration_minutes } : {}),
      }).select('id'));
      if (!restored.length) throw new Error(STALE_UNDO_ERROR);
      await pinOneOff(supabase, userId, blockId, values.start_date, pin);
      return null;
    }
    if (block.is_all_day) {
      if (row) { row.start_time = null; row.duration_minutes = null; }
      if (expectedValues) { expectedValues.start_time = null; expectedValues.duration_minutes = null; }
    }
    if (row?.is_skipped && (block as Pick<PlannerBlock, 'source_type'>).source_type === 'task') throw new Error('Task blocks cannot be skipped; delete the session instead.');
    const table = plannerWriteClient(supabase).from('planner_block_exceptions');
    const key = { user_id: userId, block_id: blockId, original_date: dateKey };
    if (expected === undefined) {
      written(row
        ? await table.upsert({ ...key, ...row }, { onConflict: 'block_id,original_date' })
        : await whereStillStored(table.delete(), key));
      return null;
    }
    let restored: boolean;
    if (expectedValues) {
      restored = written<unknown[]>(await whereStillStored(row ? table.update(row) : table.delete(), { ...key, ...expectedValues }).select('id')).length > 0;
    } else if (row) {
      restored = written<unknown[]>(await table.upsert({ ...key, ...row }, { onConflict: 'block_id,original_date', ignoreDuplicates: true }).select('id')).length > 0;
    } else {
      restored = written<unknown[]>(await whereStillStored(table.select('id'), key)).length === 0;
    }
    if (!restored) throw new Error(STALE_UNDO_ERROR);
    return null;
  });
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
  /**
   * The exception before the move (null = none). The move only set the start time, so it left `previous` (or, when null,
   * an unskipped, unpinned exception without other values) with `startTime: to.startTime`: that is Undo's `expected`.
   * Undo: restorePlannerBlockException(blockId, originalDate, previous, { keepInPlace: true, expected }).
   */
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
async function claimAutoMove(supabase: Client, userId: string, blockId: string, originalDate: string, previous: PlannerBlockException | undefined, startTime: string, block?: PlannerBlock) {
  if (block?.is_one_off) {
    return written<unknown[]>(await plannerWriteClient(supabase).from('planner_blocks').update({ start_time: startTime }).eq('id', blockId).eq('user_id', userId).eq('start_time', block.start_time).eq('start_date', block.start_date).eq('duration_minutes', block.duration_minutes).eq('is_one_off', true).eq('is_all_day', false).select('id')).length > 0;
  }
  const table = plannerWriteClient(supabase).from('planner_block_exceptions');
  if (!previous) {
    const { data, error } = await table.upsert(
      { user_id: userId, block_id: blockId, original_date: originalDate, is_skipped: false, moved_date: null, start_time: startTime, duration_minutes: null, keep_in_place: false },
      { onConflict: 'block_id,original_date', ignoreDuplicates: true },
    ).select('id');
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  }
  const { data, error } = await whereStillStored(table.update({ start_time: startTime }), {
    id: previous.id, user_id: userId, is_skipped: false, keep_in_place: false,
    moved_date: previous.moved_date, start_time: previous.start_time, duration_minutes: previous.duration_minutes,
  }).select('id');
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
    const { supabase, userId } = await requireClaimsClient();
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
        if (!await claimAutoMove(supabase, userId, item.blockId, item.originalDate, previous, to.startTime, week.blocks.find((block) => block.id === item.blockId))) {
          result.couldNotMove = stuck.filter((entry) => entry.order < order).map((entry) => entry.item);
          result.stoppedEarly = true;
          break;
        }
        result.moved.push({
          ...item, from: { dateKey: occurrence.dateKey, startTime: occurrence.startTime!.slice(0, 5) }, to, because,
          previous: week.blocks.find((block) => block.id === item.blockId)?.is_one_off
            ? { isSkipped: false, movedDate: occurrence.dateKey, startTime: occurrence.startTime!.slice(0, 5), durationMinutes: occurrence.durationMinutes }
            : previous ? exceptionSnapshot(previous) : null,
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
  const { supabase, userId } = await requireClaimsClient();
  const [templates, defaults] = await Promise.all([
    supabase.from('planner_log_templates').select('*').eq('user_id', userId).order('name'),
    supabase.from('planner_log_weekday_defaults').select('*').eq('user_id', userId),
  ]);
  if (templates.error || defaults.error) throw templates.error ?? defaults.error;
  return { templates: (templates.data ?? []) as PlannerLogTemplate[], defaults: (defaults.data ?? []) as PlannerLogWeekdayDefault[] };
}

export async function savePlannerLogTemplate(id: string | null, name: string, fields: PlannerLogField[]): Promise<PlannerActionResult<PlannerLogTemplate>> {
  return plannerMutation(async (supabase, userId) => {
    const values = { name: requireText(name, 'Template name', 80), fields: validateLogFields(fields) };
    return written<PlannerLogTemplate>(id
      ? await plannerWriteClient(supabase).from('planner_log_templates').update(values).eq('id', id).eq('user_id', userId).select().single()
      : await plannerWriteClient(supabase).from('planner_log_templates').insert({ user_id: userId, ...values }).select().single());
  }, settingsRefresh);
}

export async function deletePlannerLogTemplate(id: string): Promise<PlannerActionResult> {
  return plannerMutation(async (supabase, userId) => {
    const { count } = await supabase.from('planner_log_templates').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if ((count ?? 0) <= 1) throw new Error('Keep at least one daily-log template.');
    written(await supabase.from('planner_log_templates').delete().eq('id', id).eq('user_id', userId));
    return null;
  }, settingsRefresh);
}

export async function setPlannerWeekdayDefault(weekday: number, templateId: string): Promise<PlannerActionResult<PlannerLogWeekdayDefault>> {
  return plannerMutation(async (supabase, userId) => {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error('Weekday is invalid.');
    return written<PlannerLogWeekdayDefault>(await plannerWriteClient(supabase).from('planner_log_weekday_defaults').upsert({ user_id: userId, weekday, template_id: templateId }, { onConflict: 'user_id,weekday' }).select().single());
  }, settingsRefresh);
}

async function ownedLogTemplate(supabase: Client, userId: string, templateId: string) {
  const { data } = await supabase.from('planner_log_templates').select('*').eq('id', templateId).eq('user_id', userId).maybeSingle();
  if (!data) throw new Error('Template not found.');
  return data as PlannerLogTemplate;
}

export async function startPlannerDayLog(dateKey: string, templateId: string): Promise<PlannerActionResult<PlannerDayLog>> {
  return plannerMutation(async (supabase, userId) => {
    validateDate(dateKey);
    const template = await ownedLogTemplate(supabase, userId, templateId);
    return written<PlannerDayLog>(await plannerWriteClient(supabase).from('planner_day_logs').upsert({ user_id: userId, log_date: dateKey, template_id: template.id, template_name: template.name, template_snapshot: template.fields, values: {}, is_private: false }, { onConflict: 'user_id,log_date', ignoreDuplicates: true }).select().single());
  });
}

export async function savePlannerDayLog(dateKey: string, values: Record<string, PlannerLogValue>, isPrivate: boolean): Promise<PlannerActionResult<PlannerDayLog>> {
  return plannerMutation(async (supabase, userId) => {
    validateDate(dateKey);
    const { data: currentData } = await supabase.from('planner_day_logs').select('*').eq('user_id', userId).eq('log_date', dateKey).maybeSingle();
    const current = currentData as PlannerDayLog | null;
    if (!current) throw new Error('Start this daily log before saving.');
    const validatedValues = validateLogValues(validateLogFields(current.template_snapshot), values);
    return written<PlannerDayLog>(await plannerWriteClient(supabase).from('planner_day_logs').update({ values: validatedValues, is_private: isPrivate }).eq('id', current.id).eq('user_id', userId).select().single());
  });
}

export async function switchPlannerDayLogTemplate(dateKey: string, templateId: string): Promise<PlannerActionResult<PlannerDayLog>> {
  return plannerMutation(async (supabase, userId) => {
    validateDate(dateKey);
    const template = await ownedLogTemplate(supabase, userId, templateId);
    return written<PlannerDayLog>(await plannerWriteClient(supabase).from('planner_day_logs').update({ template_id: template.id, template_name: template.name, template_snapshot: template.fields, values: {} }).eq('user_id', userId).eq('log_date', dateKey).select().single());
  });
}
