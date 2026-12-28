import 'server-only';

import { addCalendarDays, assertDateKey, calendarDaysBetween, dateKeyFromDate, dateKeyFromTimestamp, localDayIntervalUtc, localDayStartUtc, startOfCalendarWeek } from '@/lib/calendar-date';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { getHabitsDueOnDate } from '@/lib/habits/schedule-rules';
import { habitBlockLateness } from '@/lib/planner/block-lateness';
import { buildPlannerBlockTaskStatus, buildPlannerHabitCompletions } from '@/lib/planner/block-status';
import { loadPlannerEventsForWeek, withMissingParents } from '@/lib/planner/event-reads';
import { loadDayTaskStatesThrough, loadLatenessBlockExceptions } from '@/lib/planner/lateness-reads';
import { selectPlannerHabitTray } from '@/lib/planner/due-habits';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import { buildPlannerReminderCuesFromWeek } from '@/lib/planner/reminders';
import { selectAllPages } from '@/lib/supabase/paging';
import type { createClient } from '@/lib/supabase/server';
import type { DayTask, DayTaskState, Habit, HabitCompletion, Note } from '@/types/database';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerEventException,
  PlannerExternalCalendar,
  PlannerExternalConnectionSummary,
  PlannerExternalEvent,
  PlannerLogTemplate,
  PlannerLogWeekdayDefault,
  PlannerWeekData,
} from '@/types/planner';

/**
 * Server-side planner reads for an already verified user. This module is not a server action file, so these
 * functions are not callable from the client: callers pass the server client and the subject from verified claims,
 * the profile time zone, and the privacy cookie result. Client-callable entry points live in `@/actions/planner`
 * and authenticate first.
 */
export interface PlannerReadContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  timeZone: string;
  includePrivate: boolean;
}

/** Validates a one-week request and returns its end date key. */
export function assertPlannerWeek(startDateKey: string, selectedDateKey: string): string {
  assertDateKey(startDateKey); assertDateKey(selectedDateKey);
  const endDateKey = addCalendarDays(startDateKey, 6);
  if (selectedDateKey < startDateKey || selectedDateKey > endDateKey) throw new Error('Selected date must be inside the requested week.');
  if (calendarDaysBetween(startDateKey, endDateKey) !== 6) throw new Error('Planner loads exactly one week at a time.');
  return endDateKey;
}

export async function loadPlannerWeekForUser(context: PlannerReadContext, startDateKey: string, selectedDateKey: string): Promise<PlannerWeekData> {
  const endDateKey = assertPlannerWeek(startDateKey, selectedDateKey);
  const { supabase, userId, timeZone, includePrivate } = context;
  const { start: notesStart } = localDayIntervalUtc(startDateKey, timeZone);
  const { end: notesEnd } = localDayIntervalUtc(endDateKey, timeZone);
  const externalRangeStart = localDayStartUtc(startDateKey, timeZone);
  const externalRangeEnd = localDayStartUtc(addCalendarDays(endDateKey, 1), timeZone);
  // Late badges judge tasks as of today and habit blocks with the push nudge rules: blocks that started by today,
  // their exceptions from the lookback's Monday through today (a separate paged read; the week's display read covers
  // the week and the night before it), and habit history from that Monday.
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const statesThrough = todayKey > selectedDateKey ? todayKey : selectedDateKey;
  const blocksThrough = todayKey > endDateKey ? todayKey : endDateKey;
  // Sessions of the night before can run into the week; an event can start up to 366 days before it.
  const previousDayKey = addCalendarDays(startDateKey, -1);
  const reminderHistoryStart = startOfCalendarWeek(previousDayKey);
  const eventsFrom = addCalendarDays(startDateKey, -366);

  let calendarsQuery = supabase.from('planner_calendars').select('*').eq('user_id', userId).order('position').order('created_at');
  let notesQuery = supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_dismissed', false).gte('reminder_at', notesStart).lt('reminder_at', notesEnd);
  let journalsQuery = supabase.from('journal_entries').select('id').eq('user_id', userId).eq('entry_date', selectedDateKey);
  let dayLogQuery = supabase.from('planner_day_logs').select('*').eq('user_id', userId).eq('log_date', selectedDateKey);
  let habitsQuery = supabase.from('habits').select('*').eq('user_id', userId).eq('is_active', true).order('name');
  let externalCalendarsQuery = supabase.from('planner_external_calendars').select('*').eq('user_id', userId).eq('is_visible', true).order('name');
  let externalTimedQuery = supabase.from('planner_external_events').select('*').eq('user_id', userId).eq('is_all_day', false).lt('start_at', externalRangeEnd).gt('end_at', externalRangeStart);
  // Include the previous day's whole week so a session crossing Sunday midnight has its weekly quota history.
  const weekCompletionsQuery = (from: number, to: number) => {
    let query = supabase.from('habit_completions').select('*, habits!inner(user_id, is_private)').eq('habits.user_id', userId).gte('completed_date', reminderHistoryStart).lte('completed_date', endDateKey);
    if (!includePrivate) query = query.eq('habits.is_private', false);
    return query.order('completed_date').order('id').range(from, to);
  };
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
  }

  const [calendarsResult, eventsResult, eventExceptionsResult, blocksResult, blockExceptionsResult, lateBlockExceptionsResult, tasksResult, statesResult, habitsResult, notesResult, journalResult, dayLogResult, templatesResult, defaultsResult, externalConnectionsResult, externalCalendarsResult, externalTimedResult, externalAllDayResult, lateHistoryRows, breaks, weekCompletionsResult] = await Promise.all([
    calendarsQuery,
    loadPlannerEventsForWeek(supabase, userId, startDateKey, endDateKey),
    selectAllPages<PlannerEventException>((from, to) => supabase.from('planner_event_exceptions').select('*').eq('user_id', userId).or(`and(original_date.gte.${eventsFrom},original_date.lte.${endDateKey}),and(moved_date.gte.${eventsFrom},moved_date.lte.${endDateKey})`).order('original_date').order('id').range(from, to)),
    // Paged: past task sessions stay as history, so old rows alone can fill a response.
    selectAllPages<PlannerBlock>((from, to) => supabase.from('planner_blocks').select('*').eq('user_id', userId).lte('start_date', blocksThrough).eq('is_enabled', true).order('start_date').order('id').range(from, to)),
    supabase.from('planner_block_exceptions').select('*').eq('user_id', userId).or(`and(original_date.gte.${previousDayKey},original_date.lte.${endDateKey}),and(moved_date.gte.${previousDayKey},moved_date.lte.${endDateKey})`),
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
    // Break days keep habit blocks visible as optional and suppress due state and lateness.
    loadUserBreaks(supabase, userId, breakLookbackStart(todayKey < startDateKey ? todayKey : startDateKey), blocksThrough),
    selectAllPages<HabitCompletion>(weekCompletionsQuery),
  ]);
  const firstError = [calendarsResult, eventsResult, eventExceptionsResult, blocksResult, blockExceptionsResult, lateBlockExceptionsResult, tasksResult, statesResult, habitsResult, notesResult, journalResult, dayLogResult, templatesResult, defaultsResult, externalConnectionsResult, externalCalendarsResult, externalTimedResult, externalAllDayResult].find((result) => result.error)?.error;
  if (firstError) throw new Error(firstError.message);

  const weekEventExceptions = eventExceptionsResult.data ?? [];
  const weekBlockExceptions = (blockExceptionsResult.data ?? []) as PlannerBlockException[];
  const movedIn = <T extends { moved_date: string | null }>(items: T[]) => items.filter((item) => item.moved_date && item.moved_date <= endDateKey);
  const movedInBlockIds = new Set(movedIn(weekBlockExceptions).map((item) => item.block_id));
  const [eventRows, blockRows] = await Promise.all([
    withMissingParents(supabase, 'planner_events', userId, eventsResult.data ?? [], movedIn(weekEventExceptions).map((item) => item.event_id)),
    withMissingParents(supabase, 'planner_blocks', userId, blocksResult.data ?? [], [...movedInBlockIds]),
  ]);
  if (eventRows.error) throw new Error(eventRows.error.message);
  if (blockRows.error) throw new Error(blockRows.error.message);

  const calendars = (calendarsResult.data ?? []) as PlannerCalendar[];
  const visibleCalendarIds = new Set(calendars.map((item) => item.id));
  const events = eventRows.data.filter((item) => visibleCalendarIds.has(item.calendar_id));
  const eventIds = new Set(events.map((item) => item.id));
  const eventExceptions = weekEventExceptions.filter((item) => eventIds.has(item.event_id));
  const tasks = (tasksResult.data ?? []) as DayTask[];
  const taskStates = (statesResult.data ?? []) as DayTaskState[];
  const selectedTaskStates = applyDayTaskStatesAsOf(tasks, taskStates, selectedDateKey);
  const openTasks = selectedTaskStates.filter((task) => !task.completed_at);
  const habits = (habitsResult.data ?? []) as Habit[];
  const visibleHabitIds = new Set(habits.map((item) => item.id));
  const startedBlocks = blockRows.data.filter((item) => item.is_enabled && (!item.habit_id || visibleHabitIds.has(item.habit_id)));
  const blocks = startedBlocks.filter((item) => item.start_date <= endDateKey || movedInBlockIds.has(item.id));
  const blockIds = new Set(blocks.map((item) => item.id));
  const startedBlockIds = new Set(startedBlocks.map((item) => item.id));
  const blockExceptions = weekBlockExceptions.filter((item) => blockIds.has(item.block_id));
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
  for (const habit of habits.filter((item) => item.schedule_type === 'times_per_week' && !breakDays.has(selectedDateKey) && dateKeyFromTimestamp(item.created_at, timeZone) <= selectedDateKey)) {
    const weekdayBlocks = blocks.filter((block) => block.habit_id === habit.id && !block.is_one_off && block.start_date <= endDateKey);
    if (!weekdayBlocks.length || weekdayBlocks.some((block) => block.quota_weekdays.includes(weekday))) dueHabits.push(habit);
  }
  const occurrences = buildPlannerOccurrences({ calendars, events, eventExceptions, blocks, blockExceptions, tasks, habits, notes: noteReminders, externalConnections, externalCalendars, externalEvents, rangeStart: startDateKey, rangeEnd: endDateKey, timeZone, breakDays });
  const habitTray = selectPlannerHabitTray({ habits, dueHabits, blocks, occurrences, selectedDateKey, weekday, timeZone });
  const blockHabitIds = new Set(blocks.filter((block) => block.habit_id).map((block) => block.habit_id));
  const blockHabits = habits.filter((habit) => blockHabitIds.has(habit.id));
  const blockTaskIds = new Set(blocks.filter((block) => block.task_id).map((block) => block.task_id));
  // Task blocks show the day task's status as of today whatever their date, matching Home and /tasks.
  const blockTaskStatus = buildPlannerBlockTaskStatus(tasks.filter((task) => blockTaskIds.has(task.id)), taskStates, todayKey);
  const completedBlockTaskIds = Object.values(blockTaskStatus).filter((status) => status.done).map((status) => status.id);
  const completionsFrom = occurrences.some((item) => item.kind === 'habit' && item.dateKey < startDateKey) ? reminderHistoryStart : startDateKey;
  // A failed read leaves habit done state unknown (absent) rather than showing every block as not done.
  const habitCompletions = weekCompletionsResult.error ? undefined
    : buildPlannerHabitCompletions(blockHabits, (weekCompletionsResult.data ?? []) as HabitCompletion[], completionsFrom, endDateKey);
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
    blocks, blockExceptions, occurrences, openTasks, dueHabits: habitTray, blockHabits, noteReminders,
    journalExists: Boolean(journalResult.data), dayLog, dayLogTemplate, logTemplates: templates,
    privateLogNotice: !includePrivate, habitBlockLateness: habitLateness, completedBlockTaskIds, blockTaskStatus, habitCompletions,
    breakDays: [...breakDays].sort(),
  };
}

export async function loadUpcomingPlannerReminderCuesForUser(context: PlannerReadContext, now: Date) {
  if (Number.isNaN(now.getTime())) throw new Error('Invalid reminder time.');
  const todayKey = dateKeyFromDate(now, context.timeZone);
  const week = await loadPlannerWeekForUser(context, startOfCalendarWeek(todayKey), todayKey);
  return buildPlannerReminderCuesFromWeek(week, now);
}
