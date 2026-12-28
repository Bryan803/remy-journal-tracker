import { addCalendarDays, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { isHabitDueOnDate } from '@/lib/habits/schedule-rules';
import { findPlannerConflicts } from '@/lib/planner/conflicts';
import { expandPlannerRecurrence } from '@/lib/planner/recurrence';
import { endDateForDuration, localPartsFromTimestamp } from '@/lib/planner/time';
import type { DayTask, Habit, Note } from '@/types/database';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerEvent,
  PlannerEventException,
  PlannerExternalCalendar,
  PlannerExternalConnectionSummary,
  PlannerExternalEvent,
  PlannerOccurrence,
} from '@/types/planner';

const DEFAULT_COLOR = 'sage' as const;

/** The isPrivate field, present only when true (see PlannerOccurrence.isPrivate). */
const privacyFlag = (isPrivate: boolean | undefined) => (isPrivate ? { isPrivate: true } : {});

function safeExternalHref(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch { return undefined; }
}

function eventOccurrences(
  event: PlannerEvent,
  calendar: PlannerCalendar,
  exceptions: PlannerEventException[],
  rangeStart: string,
  rangeEnd: string,
) {
  const lookback = event.is_all_day ? event.all_day_duration_days - 1 : 2;
  // Ending a series shortens recurrence_until and leaves its rule as is: whichever ends first applies.
  const seriesEnd = [event.recurrence?.until, event.recurrence_until].filter((key): key is string => Boolean(key)).sort()[0];
  const dates = expandPlannerRecurrence(event.start_date, event.recurrence && { ...event.recurrence, until: seriesEnd }, addCalendarDays(rangeStart, -lookback), rangeEnd);
  const exceptionByDate = new Map(exceptions.filter((item) => item.event_id === event.id).map((item) => [item.original_date, item]));
  const movedFromOutside = exceptions.filter((item) => item.event_id === event.id && (!seriesEnd || item.original_date <= seriesEnd) && item.moved_date && item.moved_date <= rangeEnd && !dates.includes(item.original_date));
  return [...dates.map((dateKey) => ({ dateKey, exception: exceptionByDate.get(dateKey) })), ...movedFromOutside.map((exception) => ({ dateKey: exception.original_date, exception }))]
    .flatMap(({ dateKey, exception }): PlannerOccurrence[] => {
      if (exception?.is_cancelled) return [];
      const override = exception?.override_data ?? {};
      const effectiveDate = override.start_date ?? exception?.moved_date ?? dateKey;
      const startTime = event.is_all_day ? null : (override.start_time ?? event.start_time);
      const duration = event.is_all_day ? null : (override.duration_minutes ?? event.duration_minutes);
      const allDayDuration = override.all_day_duration_days ?? event.all_day_duration_days;
      const endDateKey = event.is_all_day
        ? addCalendarDays(effectiveDate, allDayDuration - 1)
        : endDateForDuration(effectiveDate, startTime!, duration!);
      if (endDateKey < rangeStart || effectiveDate > rangeEnd) return [];
      return [{
        id: `${event.id}:${dateKey}`,
        occurrenceKey: `event:${event.id}:${dateKey}`,
        kind: 'event',
        sourceId: event.id,
        title: override.title ?? event.title,
        dateKey: effectiveDate,
        endDateKey,
        isAllDay: event.is_all_day,
        startTime,
        durationMinutes: duration,
        colorToken: calendar.color_token,
        calendarId: calendar.id,
        location: override.location === undefined ? event.location : override.location,
        notes: override.notes === undefined ? event.notes : override.notes,
        reminderOffsets: event.reminder_offsets,
        ...privacyFlag(calendar.is_private),
      }];
    });
}

function blockOccurs(block: PlannerBlock, habit: Habit | undefined, dateKey: string, timeZone: string) {
  if (block.source_type === 'task') return dateKey === block.start_date;
  if (!habit?.is_active || dateKey < block.start_date || dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
  if (block.is_one_off) return dateKey === block.start_date;
  if (habit.schedule_type === 'times_per_week') {
    const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
    return block.quota_weekdays.includes(weekday);
  }
  return isHabitDueOnDate(habit, dateKey, timeZone);
}

function blockOccurrences(
  block: PlannerBlock,
  habit: Habit | undefined,
  task: DayTask | undefined,
  exceptions: PlannerBlockException[],
  rangeStart: string,
  rangeEnd: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
) {
  if (block.source_type === 'habit' && !habit?.is_active) return [];
  const applicableExceptions = block.is_one_off ? [] : exceptions;
  const exceptionByDate = new Map(applicableExceptions.filter((item) => item.block_id === block.id).map((item) => [item.original_date, item]));
  const dates: string[] = [];
  // A session lasts at most 24 hours, so only the day before can still reach into the range.
  for (let dateKey = addCalendarDays(rangeStart, -1); dateKey <= rangeEnd; dateKey = addCalendarDays(dateKey, 1)) {
    if (blockOccurs(block, habit, dateKey, timeZone)) dates.push(dateKey);
  }
  const movedFromOutside = applicableExceptions.filter((item) => item.block_id === block.id && item.moved_date && item.moved_date <= rangeEnd && !dates.includes(item.original_date));
  return [...dates.map((dateKey) => ({ dateKey, exception: exceptionByDate.get(dateKey) })), ...movedFromOutside.map((exception) => ({ dateKey: exception.original_date, exception }))]
    .flatMap(({ dateKey, exception }): PlannerOccurrence[] => {
      if (exception?.is_skipped) return [];
      const effectiveDate = exception?.moved_date ?? dateKey;
      if (habit && effectiveDate < dateKeyFromTimestamp(habit.created_at, timeZone)) return [];
      const isBreakDay = block.source_type === 'habit' && breakDays?.has(effectiveDate);
      const startTime = block.is_all_day ? null : (exception?.start_time ?? block.start_time);
      const durationMinutes = block.is_all_day ? null : (exception?.duration_minutes ?? block.duration_minutes);
      const endDateKey = block.is_all_day ? effectiveDate : endDateForDuration(effectiveDate, startTime!, durationMinutes!);
      if (endDateKey < rangeStart || effectiveDate > rangeEnd) return [];
      return [{
        id: `${block.id}:${dateKey}`,
        occurrenceKey: `${block.source_type}:${block.id}:${dateKey}`,
        kind: block.source_type,
        sourceId: block.id,
        title: block.source_type === 'task' ? task?.name ?? 'Task session' : habit?.name ?? 'Habit',
        dateKey: effectiveDate,
        endDateKey,
        isAllDay: block.is_all_day,
        ...(isBreakDay ? { isBreakDay: true } : {}),
        ...(block.is_one_off ? { isOneOff: true } : {}),
        startTime,
        durationMinutes,
        colorToken: block.source_type === 'task' ? 'blue' : 'forest',
        calendarId: null,
        reminderOffsets: block.reminder_offsets,
        ...privacyFlag(habit?.is_private),
      }];
    });
}

function externalOccurrences(
  connections: PlannerExternalConnectionSummary[],
  calendars: PlannerExternalCalendar[],
  events: PlannerExternalEvent[],
  rangeStart: string,
  rangeEnd: string,
  timeZone: string,
) {
  const connectionById = new Map(connections.map((item) => [item.id, item]));
  const calendarById = new Map(calendars.map((item) => [item.id, item]));
  return events.flatMap((event): PlannerOccurrence[] => {
    const calendar = calendarById.get(event.external_calendar_id);
    const connection = connectionById.get(event.connection_id);
    if (!calendar?.is_visible || !connection) return [];
    const providerLabel = connection.provider === 'google' ? 'Google Calendar' : 'Microsoft Outlook';
    const privacy = privacyFlag(calendar.is_private || event.is_private);
    if (event.is_all_day) {
      if (!event.start_date || !event.end_date || event.end_date < rangeStart || event.start_date > rangeEnd) return [];
      return [{
        id: event.id, occurrenceKey: `external:${event.id}`, kind: 'external', sourceId: event.id,
        title: event.title, dateKey: event.start_date, endDateKey: event.end_date, isAllDay: true,
        startTime: null, durationMinutes: null, colorToken: calendar.color_token, calendarId: calendar.id,
        location: event.location, notes: event.notes, reminderOffsets: [], isReadOnly: true,
        href: safeExternalHref(event.web_url), provider: connection.provider, providerLabel, ...privacy,
      }];
    }
    if (!event.start_at || !event.end_at) return [];
    const start = localPartsFromTimestamp(event.start_at, timeZone);
    const durationMinutes = Math.max(1, Math.round((Date.parse(event.end_at) - Date.parse(event.start_at)) / 60_000));
    const endDateKey = endDateForDuration(start.dateKey, start.time, durationMinutes);
    if (endDateKey < rangeStart || start.dateKey > rangeEnd) return [];
    return [{
      id: event.id, occurrenceKey: `external:${event.id}`, kind: 'external', sourceId: event.id,
      title: event.title, dateKey: start.dateKey, endDateKey, isAllDay: false, startTime: start.time,
      durationMinutes, colorToken: calendar.color_token, calendarId: calendar.id,
      location: event.location, notes: event.notes, reminderOffsets: [], isReadOnly: true,
      href: safeExternalHref(event.web_url), provider: connection.provider, providerLabel, ...privacy,
    }];
  });
}

interface BuildPlannerOccurrencesInput {
  calendars: PlannerCalendar[];
  events: PlannerEvent[];
  eventExceptions: PlannerEventException[];
  blocks: PlannerBlock[];
  blockExceptions: PlannerBlockException[];
  tasks: DayTask[];
  habits: Habit[];
  notes: Note[];
  externalConnections?: PlannerExternalConnectionSummary[];
  externalCalendars?: PlannerExternalCalendar[];
  externalEvents?: PlannerExternalEvent[];
  rangeStart: string;
  rangeEnd: string;
  timeZone: string;
  /** Break day keys: habit occurrences stay visible and are flagged as optional. */
  breakDays?: ReadonlySet<string>;
}

export function buildPlannerOccurrences(input: BuildPlannerOccurrencesInput) {
  const calendars = new Map(input.calendars.map((item) => [item.id, item]));
  const tasks = new Map(input.tasks.map((item) => [item.id, item]));
  const habits = new Map(input.habits.map((item) => [item.id, item]));
  const eventItems = input.events.flatMap((event) => {
    const calendar = calendars.get(event.calendar_id);
    return calendar?.is_visible ? eventOccurrences(event, calendar, input.eventExceptions, input.rangeStart, input.rangeEnd) : [];
  });
  const blockItems = input.blocks.filter((block) => block.is_enabled).flatMap((block) => blockOccurrences(
    block, block.habit_id ? habits.get(block.habit_id) : undefined,
    block.task_id ? tasks.get(block.task_id) : undefined,
    input.blockExceptions, input.rangeStart, input.rangeEnd, input.timeZone, input.breakDays,
  ));
  const noteItems: PlannerOccurrence[] = input.notes.flatMap((note) => {
    if (!note.reminder_at) return [];
    const { dateKey, time } = localPartsFromTimestamp(note.reminder_at, input.timeZone);
    if (dateKey < input.rangeStart || dateKey > input.rangeEnd) return [];
    return [{
      id: `note:${note.id}`, occurrenceKey: `note:${note.id}`, kind: 'note', sourceId: note.id,
      title: note.title, dateKey, endDateKey: dateKey, isAllDay: false, startTime: time,
      durationMinutes: 15, colorToken: DEFAULT_COLOR, calendarId: null, reminderOffsets: [],
      isReadOnly: true, href: '/notes', notes: note.body, ...privacyFlag(note.is_private),
    }];
  });
  const externalItems = externalOccurrences(
    input.externalConnections ?? [], input.externalCalendars ?? [], input.externalEvents ?? [],
    input.rangeStart, input.rangeEnd, input.timeZone,
  );
  const items = [...eventItems, ...blockItems, ...noteItems, ...externalItems].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey) || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.title.localeCompare(b.title),
  );
  const conflicts = findPlannerConflicts(items);
  return items.map((item) => {
    const conflictsWith = conflicts.get(item.occurrenceKey) ?? [];
    return { ...item, hasConflict: conflictsWith.length > 0, conflictsWith };
  });
}
