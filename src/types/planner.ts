import type { DayTask, Habit, Note } from '@/types/database';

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
export type PlannerRecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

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

export type PlannerBlockSource = 'task' | 'habit';

export interface PlannerBlock {
  id: string;
  user_id: string;
  source_type: PlannerBlockSource;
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
export type CalendarIntegrationStatus = 'active' | 'error' | 'revoked';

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
  hasConflict?: boolean;
  lane?: number;
  laneCount?: number;
}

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
  dueHabits: Habit[];
  /** Habits referenced by habit blocks, so blocks can be completed from the timeline (Task 22). */
  blockHabits: Habit[];
  /** Day tasks referenced by task blocks, carrying effective state so they can be completed from the timeline. */
  blockTasks: DayTask[];
  noteReminders: Note[];
  journalExists: boolean;
  dayLog: PlannerDayLog | null;
  dayLogTemplate: PlannerLogTemplate | null;
  logTemplates: PlannerLogTemplate[];
  privateLogNotice: boolean;
}

export interface PlannerReminderCue {
  occurrenceKey: string;
  title: string;
  kind: PlannerOccurrenceKind;
  startsAtLabel: string;
  href: string;
}
