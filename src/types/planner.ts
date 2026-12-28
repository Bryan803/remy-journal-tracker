import type { DayTask, Habit, HabitCompletion, Note } from '@/types/database';

export type PlannerColorToken =
  | 'sage'
  | 'forest'
  | 'sky'
  | 'blue'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'clay';

export type PlannerWeekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';
type PlannerRecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** RFC 5545-shaped subset supported by Planner V1. */
export interface PlannerRecurrenceRule {
  frequency: PlannerRecurrenceFrequency;
  interval?: number;
  byWeekday?: PlannerWeekday[];
  byOrdinalWeekday?: Array<{ weekday: PlannerWeekday; ordinal: number }>;
  byMonthDay?: number[];
  byMonth?: number[];
  bySetPosition?: number[];
  count?: number;
  until?: string;
  weekStart?: PlannerWeekday;
}

export interface PlannerCalendar {
  id: string;
  user_id: string;
  name: string;
  color_token: PlannerColorToken;
  position: number;
  is_default: boolean;
  is_visible: boolean;
  is_private: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlannerEvent {
  id: string;
  user_id: string;
  calendar_id: string;
  title: string;
  is_all_day: boolean;
  start_date: string;
  start_time: string | null;
  duration_minutes: number | null;
  all_day_duration_days: number;
  location: string | null;
  notes: string | null;
  recurrence: PlannerRecurrenceRule | null;
  recurrence_until: string | null;
  reminder_offsets: number[];
  created_at: string;
  updated_at: string;
}

export interface PlannerEventException {
  id: string;
  user_id: string;
  event_id: string;
  original_date: string;
  is_cancelled: boolean;
  override_data: Partial<Pick<PlannerEvent, 'title' | 'start_date' | 'start_time' | 'duration_minutes' | 'all_day_duration_days' | 'location' | 'notes'>> | null;
  moved_date: string | null;
  created_at: string;
  updated_at: string;
}

type PlannerBlockSource = 'task' | 'habit';

export interface PlannerBlock {
  id: string;
  user_id: string;
  source_type: PlannerBlockSource;
  is_all_day: boolean;
  is_one_off: boolean;
  task_id: string | null;
  habit_id: string | null;
  start_date: string;
  start_time: string;
  duration_minutes: number;
  reminder_offsets: number[];
  quota_weekdays: number[];
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlannerBlockException {
  id: string;
  user_id: string;
  block_id: string;
  original_date: string;
  is_skipped: boolean;
  moved_date: string | null;
  start_time: string | null;
  duration_minutes: number | null;
  /** Pinned for this day: Planner auto-resolve never moves the occurrence. */
  keep_in_place: boolean;
  created_at: string;
  updated_at: string;
}

export type PlannerLogFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'time'
  | 'checkbox'
  | 'rating'
  | 'single_choice';

export interface PlannerLogField {
  id: string;
  label: string;
  type: PlannerLogFieldType;
  required?: boolean;
  options?: string[];
}

export interface PlannerLogTemplate {
  id: string;
  user_id: string;
  name: string;
  fields: PlannerLogField[];
  created_at: string;
  updated_at: string;
}

export interface PlannerLogWeekdayDefault {
  id: string;
  user_id: string;
  weekday: number;
  template_id: string;
  created_at: string;
  updated_at: string;
}

export type PlannerLogValue = string | number | boolean | null;

export interface PlannerDayLog {
  id: string;
  user_id: string;
  log_date: string;
  template_id: string | null;
  template_name: string;
  template_snapshot: PlannerLogField[];
  values: Record<string, PlannerLogValue>;
  is_private: boolean;
  created_at: string;
  updated_at: string;
}

export type CalendarIntegrationProvider = 'google' | 'microsoft';
type CalendarIntegrationStatus = 'active' | 'error' | 'revoked';

export interface PlannerExternalConnection {
  id: string;
  user_id: string;
  provider: CalendarIntegrationProvider;
  provider_account_id: string;
  account_email: string | null;
  account_name: string | null;
  access_token_ciphertext: string;
  refresh_token_ciphertext: string | null;
  token_expires_at: string | null;
  scopes: string[];
  status: CalendarIntegrationStatus;
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/** Safe connection shape returned to client components. OAuth ciphertext is never included. */
export type PlannerExternalConnectionSummary = Omit<
  PlannerExternalConnection,
  'access_token_ciphertext' | 'refresh_token_ciphertext'
>;

export interface PlannerExternalCalendar {
  id: string;
  user_id: string;
  connection_id: string;
  provider_calendar_id: string;
  name: string;
  color_token: PlannerColorToken;
  provider_color: string | null;
  calendar_timezone: string | null;
  is_visible: boolean;
  is_private: boolean;
  is_primary: boolean;
  is_read_only: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlannerExternalEvent {
  id: string;
  user_id: string;
  connection_id: string;
  external_calendar_id: string;
  provider_event_id: string;
  title: string;
  is_all_day: boolean;
  start_at: string | null;
  end_at: string | null;
  start_date: string | null;
  end_date: string | null;
  location: string | null;
  notes: string | null;
  web_url: string | null;
  is_private: boolean;
  provider_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlannerIntegrationSettings {
  configuredProviders: Record<CalendarIntegrationProvider, boolean>;
  connections: PlannerExternalConnectionSummary[];
  calendars: PlannerExternalCalendar[];
}

export type PlannerOccurrenceKind = 'event' | 'task' | 'habit' | 'note' | 'external';

/** One normalized rendering shape for local and future external sources. */
export interface PlannerOccurrence {
  id: string;
  occurrenceKey: string;
  kind: PlannerOccurrenceKind;
  sourceId: string;
  title: string;
  dateKey: string;
  endDateKey: string;
  isAllDay: boolean;
  startTime: string | null;
  durationMinutes: number | null;
  colorToken: PlannerColorToken;
  calendarId: string | null;
  location?: string | null;
  notes?: string | null;
  reminderOffsets: number[];
  isReadOnly?: boolean;
  href?: string;
  provider?: CalendarIntegrationProvider;
  providerLabel?: string;
  /**
   * Set (true) only on items the privacy lock hides: events in a private calendar, private external events or calendars,
   * blocks of private habits, private note reminders. Absent on everything else.
   */
  isPrivate?: boolean;
  /** Habit occurrence on a break: optional, never busy or late. */
  isBreakDay?: boolean;
  /** Habit block planned only for this date. */
  isOneOff?: boolean;
  hasConflict?: boolean;
  /** occurrenceKeys of the items this one clashes with (see findPlannerConflicts). */
  conflictsWith?: string[];
}

/** A planned habit's habit_completions row for one date, with `done` from isHabitCompletionComplete (same rule as Home). */
export type PlannerHabitCompletion = HabitCompletion & { done: boolean };

/** A task block's day task with its state applied as of today (latest day_task_states rule), plus `done` (isDayTaskComplete). */
export type PlannerBlockTaskStatus = Pick<
  DayTask,
  'id' | 'name' | 'task_date' | 'type' | 'target_value' | 'target_unit' | 'current_value' | 'completed_time' | 'submitted_at' | 'completed_at' | 'source_task_id'
> & { state_date: string | null; done: boolean };

/** Planner tray metadata. Optional for older cached week data. */
export type PlannerTrayHabit = Habit & {
  isDue?: boolean;
  isPlanned?: boolean;
  isPlannedOnDate?: boolean;
  /** Repeating occurrences only; one-offs never reserve a weekly habit's week. */
  isPlannedThisWeek?: boolean;
};

export interface PlannerWeekData {
  startDateKey: string;
  endDateKey: string;
  selectedDateKey: string;
  timeZone: string;
  calendars: PlannerCalendar[];
  externalConnections: PlannerExternalConnectionSummary[];
  externalCalendars: PlannerExternalCalendar[];
  events: PlannerEvent[];
  eventExceptions: PlannerEventException[];
  blocks: PlannerBlock[];
  blockExceptions: PlannerBlockException[];
  occurrences: PlannerOccurrence[];
  openTasks: DayTask[];
  dueHabits: PlannerTrayHabit[];
  /** Habits referenced by habit blocks, so blocks can be completed from the timeline (Task 22). */
  blockHabits: Habit[];
  noteReminders: Note[];
  journalExists: boolean;
  dayLog: PlannerDayLog | null;
  dayLogTemplate: PlannerLogTemplate | null;
  logTemplates: PlannerLogTemplate[];
  privateLogNotice: boolean;
  /**
   * Late habit blocks by block id, computed with the push nudge rules (src/lib/planner/block-lateness.ts):
   * runStart = this block's undone run start, lateSince = the habit's (N = daysLate(lateSince, today)).
   * On-time blocks are absent; the whole field is absent when history was not loaded.
   */
  habitBlockLateness?: Record<string, { runStart: string; lateSince: string }>;
  /** Task-block task ids complete as of today (latest day_task_states rule), for late badges. Absent when not loaded. */
  completedBlockTaskIds?: string[];
  /**
   * Completions of habits with blocks this week, dated inside the week, keyed by plannerHabitCompletionKey(habitId, dateKey)
   * (`${habitId}:${dateKey}`). A missing key means nothing is logged for that date. Absent when the read failed.
   */
  habitCompletions?: Record<string, PlannerHabitCompletion>;
  /** Task-block day tasks by day-task id (block.task_id), state as of today whatever the block's date. Absent when not loaded. */
  blockTaskStatus?: Record<string, PlannerBlockTaskStatus>;
  /** Break day keys from the lateness lookback through the week's end (late badges skip them). */
  breakDays?: string[];
}

export interface PlannerReminderCue {
  occurrenceKey: string;
  title: string;
  kind: PlannerOccurrenceKind;
  startsAtLabel: string;
  href: string;
}
