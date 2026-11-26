'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { addCalendarDays, assertDateKey, calendarDaysBetween, dateKeyFromDate, localDayIntervalUtc, localDayStartUtc } from '@/lib/calendar-date';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { getHabitsDueOnDate } from '@/lib/habits/schedule-rules';
import { habitBlockLateness } from '@/lib/planner/block-lateness';
import { buildPlannerBlockTaskStatus, buildPlannerHabitCompletions } from '@/lib/planner/block-status';
import { loadDayTaskStatesThrough, loadLatenessBlockExceptions } from '@/lib/planner/lateness-reads';
import { selectUnplannedDueHabits } from '@/lib/planner/due-habits';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import { buildPlannerReminderCues } from '@/lib/planner/reminders';
import { expandPlannerRecurrence } from '@/lib/planner/recurrence';
import {
  PLANNER_COLOR_TOKENS,
  optionalText,
  requireText,
  validateDate,
  validateLogFields,
  validateLogValues,
  validateRecurrence,
  validateReminderOffsets,
  validateTime,
} from '@/lib/planner/validation';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { selectAllPages } from '@/lib/supabase/paging';
import type { DayTask, DayTaskState, Habit, HabitCompletion, Note, Profile } from '@/types/database';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerEvent,
  PlannerEventException,
  PlannerExternalCalendar,
  PlannerExternalConnectionSummary,
  PlannerExternalEvent,
  PlannerLogField,
  PlannerLogTemplate,
  PlannerLogValue,
  PlannerLogWeekdayDefault,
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

export async function loadPlannerWeek(startDateKey: string, selectedDateKey: string): Promise<PlannerWeekData> {
  assertDateKey(startDateKey); assertDateKey(selectedDateKey);
  const endDateKey = addCalendarDays(startDateKey, 6);
  if (selectedDateKey < startDateKey || selectedDateKey > endDateKey) throw new Error('Selected date must be inside the requested week.');
  if (calendarDaysBetween(startDateKey, endDateKey) !== 6) throw new Error('Planner loads exactly one week at a time.');
  const { supabase, userId } = await authenticatedClient();
  const includePrivate = await isPrivacyUnlocked();
  const { data: profileData } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const { start: notesStart } = localDayIntervalUtc(startDateKey, timeZone);
  const { end: notesEnd } = localDayIntervalUtc(endDateKey, timeZone);
  const externalRangeStart = localDayStartUtc(startDateKey, timeZone);
  const externalRangeEnd = localDayStartUtc(addCalendarDays(endDateKey, 1), timeZone);
  // Late badges judge tasks as of today and habit blocks with the push nudge rules: blocks that started by today,
  // their exceptions from the lookback's Monday through today (a separate paged read; the week's display read stays
  // one week), and habit history from that Monday.
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const statesThrough = todayKey > selectedDateKey ? todayKey : selectedDateKey;
  const blocksThrough = todayKey > endDateKey ? todayKey : endDateKey;

  let calendarsQuery = supabase.from('planner_calendars').select('*').eq('user_id', userId).order('position').order('created_at');
  let notesQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_dismissed', false).gte('reminder_at', notesStart).lt('reminder_at', notesEnd);
  let journalsQuery = supabase.from('journal_entries').select('id').eq('user_id', userId).eq('entry_date', selectedDateKey);
  let dayLogQuery = supabase.from('planner_day_logs').select('*').eq('user_id', userId).eq('log_date', selectedDateKey);
  let habitsQuery = supabase.from('habits').select('*').eq('user_id', userId).eq('is_active', true).order('name');
  let externalCalendarsQuery = supabase.from('planner_external_calendars').select('*').eq('user_id', userId).eq('is_visible', true).order('name');
  let externalTimedQuery = supabase.from('planner_external_events').select('*').eq('user_id', userId).eq('is_all_day', false).lt('start_at', externalRangeEnd).gt('end_at', externalRangeStart);
  // Habit block done state: the week's completions (at most 7 rows per habit), narrowed to planned habits below.
  let weekCompletionsQuery = supabase.from('habit_completions').select('*, habits!inner(user_id, is_private)').eq('habits.user_id', userId).gte('completed_date', startDateKey).lte('completed_date', endDateKey);
  let externalAllDayQuery = supabase.from('planner_external_events').select('*').eq('user_id', userId).eq('is_all_day', true).lte('start_date', endDateKey).gte('end_date', startDateKey);
  if (!includePrivate) {
    calendarsQuery = calendarsQuery.eq('is_private', false);
    notesQuery = notesQuery.eq('is_private', false);
    journalsQuery = journalsQuery.eq('is_private', false);
    dayLogQuery = dayLogQuery.eq('is_private', false);
    habitsQuery = habitsQuery.eq('is_private', false);
    externalCalendarsQuery = externalCalendarsQuery.eq('is_private', false);
    externalTimedQuery = externalTimedQuery.eq('is_private', false);
    externalAllDayQuery = externalAllDayQuery.eq('is_private', false);
    weekCompletionsQuery = weekCompletionsQuery.eq('habits.is_private', false);
  }

  const [calendarsResult, eventsResult, eventExceptionsResult, blocksResult, blockExceptionsResult, lateBlockExceptionsResult, tasksResult, statesResult, habitsResult, notesResult, journalResult, dayLogResult, templatesResult, defaultsResult, externalConnectionsResult, externalCalendarsResult, externalTimedResult, externalAllDayResult, lateHistoryRows, breaks, weekCompletionsResult] = await Promise.all([
    calendarsQuery,
    supabase.from('planner_events').select('*').eq('user_id', userId).lte('start_date', endDateKey).or(`recurrence_until.is.null,recurrence_until.gte.${startDateKey}`).order('start_date'),
    supabase.from('planner_event_exceptions').select('*').eq('user_id', userId).or(`and(original_date.gte.${addCalendarDays(startDateKey, -366)},original_date.lte.${endDateKey}),and(moved_date.gte.${startDateKey},moved_date.lte.${endDateKey})`),
    supabase.from('planner_blocks').select('*').eq('user_id', userId).lte('start_date', blocksThrough).eq('is_enabled', true),
    supabase.from('planner_block_exceptions').select('*').eq('user_id', userId).or(`and(original_date.gte.${startDateKey},original_date.lte.${endDateKey}),and(moved_date.gte.${startDateKey},moved_date.lte.${endDateKey})`),
    loadLatenessBlockExceptions(supabase, userId, todayKey),
    // Paged: task blocks point at the newest and future day tasks, which sort last. id makes the page order unique.
    selectAllPages<DayTask>((from, to) => supabase.from('day_tasks').select('*').eq('user_id', userId).order('task_date').order('created_at').order('id').range(from, to)),
    loadDayTaskStatesThrough(supabase, userId, statesThrough),
    habitsQuery,
    notesQuery.order('reminder_at'),
    journalsQuery.maybeSingle(),
    dayLogQuery.maybeSingle(),
    supabase.from('planner_log_templates').select('*').eq('user_id', userId).order('name'),
    supabase.from('planner_log_weekday_defaults').select('*').eq('user_id', userId),
    supabase.from('planner_external_connections').select('id,user_id,provider,provider_account_id,account_email,account_name,token_expires_at,scopes,status,last_sync_at,last_error,created_at,updated_at').eq('user_id', userId),
    externalCalendarsQuery,
    externalTimedQuery,
    externalAllDayQuery,
    loadHabitLatenessHistory(supabase, userId, todayKey),
    // Break days: habit blocks and due habits pause on them, and late badges skip them.
    loadUserBreaks(supabase, userId, breakLookbackStart(todayKey < startDateKey ? todayKey : startDateKey), blocksThrough),
    weekCompletionsQuery.order('completed_date').order('id'),
  ]);
  const firstError = [calendarsResult, eventsResult, eventExceptionsResult, blocksResult, blockExceptionsResult, lateBlockExceptionsResult, tasksResult, statesResult, habitsResult, notesResult, journalResult, dayLogResult, templatesResult, defaultsResult, externalConnectionsResult, externalCalendarsResult, externalTimedResult, externalAllDayResult].find((result) => result.error)?.error;
  if (firstError) throw new Error(firstError.message);

  const calendars = (calendarsResult.data ?? []) as PlannerCalendar[];
  const visibleCalendarIds = new Set(calendars.map((item) => item.id));
  const events = ((eventsResult.data ?? []) as PlannerEvent[]).filter((item) => visibleCalendarIds.has(item.calendar_id));
  const eventIds = new Set(events.map((item) => item.id));
  const eventExceptions = ((eventExceptionsResult.data ?? []) as PlannerEventException[]).filter((item) => eventIds.has(item.event_id));
  const tasks = (tasksResult.data ?? []) as DayTask[];
  const taskStates = (statesResult.data ?? []) as DayTaskState[];
  const selectedTaskStates = applyDayTaskStatesAsOf(tasks, taskStates, selectedDateKey);
  const openTasks = selectedTaskStates.filter((task) => !task.completed_at);
  const habits = (habitsResult.data ?? []) as Habit[];
  const visibleHabitIds = new Set(habits.map((item) => item.id));
  const startedBlocks = ((blocksResult.data ?? []) as PlannerBlock[]).filter((item) => !item.habit_id || visibleHabitIds.has(item.habit_id));
  const blocks = startedBlocks.filter((item) => item.start_date <= endDateKey);
  const blockIds = new Set(blocks.map((item) => item.id));
  const startedBlockIds = new Set(startedBlocks.map((item) => item.id));
  const blockExceptions = ((blockExceptionsResult.data ?? []) as PlannerBlockException[]).filter((item) => blockIds.has(item.block_id));
  const lateBlockExceptions = (lateBlockExceptionsResult.data ?? []).filter((item) => startedBlockIds.has(item.block_id));
  const noteReminders = (notesResult.data ?? []) as Note[];
  const templates = (templatesResult.data ?? []) as PlannerLogTemplate[];
  const defaults = (defaultsResult.data ?? []) as PlannerLogWeekdayDefault[];
  const externalConnections = (externalConnectionsResult.data ?? []) as PlannerExternalConnectionSummary[];
  const externalCalendars = (externalCalendarsResult.data ?? []) as PlannerExternalCalendar[];
  const visibleExternalCalendarIds = new Set(externalCalendars.map((item) => item.id));
  const externalEvents = ([...(externalTimedResult.data ?? []), ...(externalAllDayResult.data ?? [])] as PlannerExternalEvent[])
    .filter((item) => visibleExternalCalendarIds.has(item.external_calendar_id));
  const dayLog = dayLogResult.data as PlannerDayLog | null;
  const weekday = new Date(`${selectedDateKey}T00:00:00.000Z`).getUTCDay();
  const defaultTemplateId = defaults.find((item) => item.weekday === weekday)?.template_id;
  const dayLogTemplate = dayLog
    ? ({ ...templates.find((item) => item.id === dayLog.template_id), id: dayLog.template_id ?? 'snapshot', user_id: userId, name: dayLog.template_name, fields: dayLog.template_snapshot, created_at: dayLog.created_at, updated_at: dayLog.updated_at } as PlannerLogTemplate)
    : templates.find((item) => item.id === defaultTemplateId) ?? templates[0] ?? null;
  const breakDays = breaks.days;
  const dueHabits = getHabitsDueOnDate(habits, selectedDateKey, timeZone, breakDays);
  for (const habit of habits.filter((item) => item.schedule_type === 'times_per_week' && !breakDays.has(selectedDateKey))) {
    const weekdayBlocks = blocks.filter((block) => block.habit_id === habit.id);
    if (!weekdayBlocks.length || weekdayBlocks.some((block) => block.quota_weekdays.includes(weekday))) dueHabits.push(habit);
  }
  const occurrences = buildPlannerOccurrences({ calendars, events, eventExceptions, blocks, blockExceptions, tasks, habits, notes: noteReminders, externalConnections, externalCalendars, externalEvents, rangeStart: startDateKey, rangeEnd: endDateKey, timeZone, breakDays });
  const unplannedDueHabits = selectUnplannedDueHabits({ habits, dueHabits, blocks, occurrences, selectedDateKey, weekday });
  const blockHabitIds = new Set(blocks.filter((block) => block.habit_id).map((block) => block.habit_id));
  const blockHabits = habits.filter((habit) => blockHabitIds.has(habit.id));
  const blockTaskIds = new Set(blocks.filter((block) => block.task_id).map((block) => block.task_id));
  // Task blocks show the day task's status as of today whatever their date, matching Home and /tasks.
  const blockTaskStatus = buildPlannerBlockTaskStatus(tasks.filter((task) => blockTaskIds.has(task.id)), taskStates, todayKey);
  const completedBlockTaskIds = Object.values(blockTaskStatus).filter((status) => status.done).map((status) => status.id);
  // A failed read leaves habit done state unknown (absent) rather than showing every block as not done.
  const habitCompletions = weekCompletionsResult.error ? undefined
    : buildPlannerHabitCompletions(blockHabits, (weekCompletionsResult.data ?? []) as HabitCompletion[], startDateKey, endDateKey);
  // Visible habits only (privacy filter above). A failed history read shows no habit badges rather than guessing.
  const lateBlocks = startedBlocks.filter((block) => block.source_type === 'habit' && block.start_date <= todayKey);
  const lateHabitIds = new Set(lateBlocks.map((block) => block.habit_id));
  const habitLateness = lateHistoryRows === undefined ? undefined : habitBlockLateness({
    blocks: lateBlocks, blockExceptions: lateBlockExceptions, habits: habits.filter((habit) => lateHabitIds.has(habit.id)),
    completions: lateHistoryRows.filter((completion) => lateHabitIds.has(completion.habit_id)),
    todayKey, timeZone, breakDays,
  });

  return {
    startDateKey, endDateKey, selectedDateKey, timeZone, calendars, externalConnections, externalCalendars, events, eventExceptions,
    blocks, blockExceptions, occurrences, openTasks, dueHabits: unplannedDueHabits, blockHabits, noteReminders,
    journalExists: Boolean(journalResult.data), dayLog, dayLogTemplate, logTemplates: templates,
    privateLogNotice: !includePrivate, habitBlockLateness: habitLateness, completedBlockTaskIds, blockTaskStatus, habitCompletions,
    breakDays: [...breakDays].sort(),
  };
}

export async function loadUpcomingPlannerReminderCues(nowIso?: string) {
  const { supabase, userId } = await authenticatedClient();
  const { data: profileData } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const now = nowIso ? new Date(nowIso) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error('Invalid reminder time.');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const todayKey = `${value('year')}-${value('month')}-${value('day')}`;
  const weekStart = addCalendarDays(todayKey, -(new Date(`${todayKey}T00:00:00.000Z`).getUTCDay() || 7) + 1);
  const week = await loadPlannerWeek(weekStart, todayKey);
  return buildPlannerReminderCues(week.occurrences, timeZone, now);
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
  const duration = input.isAllDay ? null : Number(input.durationMinutes ?? 60);
  if (duration !== null && (!Number.isInteger(duration) || duration < 15 || duration > 2880 || duration % 15 !== 0)) throw new Error('Duration must use 15-minute steps.');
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
  const duration = Number(input.durationMinutes);
  if (!Number.isInteger(duration) || duration < 15 || duration > 1440 || duration % 15 !== 0) throw new Error('Duration must use 15-minute steps.');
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

export async function setPlannerBlockException(blockId: string, originalDate: string, input: { skipped?: boolean; movedDate?: string | null; startTime?: string | null; durationMinutes?: number | null }): Promise<PlannerActionResult<PlannerBlockException>> {
  try {
    const { supabase, userId } = await authenticatedClient();
    const dateKey = validateDate(originalDate);
    const movedDate = input.movedDate ? validateDate(input.movedDate) : null;
    const startTime = input.startTime ? validateTime(input.startTime) : null;
    const duration = input.durationMinutes == null ? null : Number(input.durationMinutes);
    if (duration !== null && (!Number.isInteger(duration) || duration < 15 || duration > 1440 || duration % 15 !== 0)) throw new Error('Duration must use 15-minute steps.');
    if (input.skipped) {
      // Task sessions are deleted, never skipped: a skip record outside the bounded lateness reads would read as a
      // missed task and nudge "Late 60 days".
      const { data: block, error: blockError } = await supabase.from('planner_blocks').select('source_type').eq('id', blockId).eq('user_id', userId).maybeSingle();
      if (blockError) throw blockError;
      if (!block) throw new Error('Planner block not found.');
      if ((block as Pick<PlannerBlock, 'source_type'>).source_type === 'task') throw new Error('Task blocks cannot be skipped; delete the session instead.');
    }
    const { data, error } = await plannerWriteClient(supabase).from('planner_block_exceptions').upsert({ user_id: userId, block_id: blockId, original_date: dateKey, is_skipped: Boolean(input.skipped), moved_date: movedDate, start_time: startTime, duration_minutes: duration }, { onConflict: 'block_id,original_date' }).select().single();
    if (error) throw error;
    plannerRefresh();
    return { data: data as PlannerBlockException, error: null };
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
