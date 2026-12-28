import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerEvent,
  PlannerEventException,
  PlannerExternalCalendar,
  PlannerExternalConnection,
  PlannerExternalEvent,
  PlannerLogTemplate,
  PlannerLogWeekdayDefault,
} from '@/types/planner';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type HabitType = 'yes_no' | 'tracker' | 'count' | 'timed' | 'time' | 'input';

export type ScheduleType = 'daily' | 'specific_days' | 'times_per_week' | 'every_x_days';

export type AttachmentType = 'image' | 'link';
export type NoteType = 'regular' | 'reminder';
export type DayTaskType = 'time' | 'track' | 'yes_no';
export type TrackerMode = 'choice' | 'number';

export interface SpecificDaysConfig {
  days: number[];
}

export interface TimesPerWeekConfig {
  times: number;
}

export interface EveryXDaysConfig {
  interval: number;
  start_date: string;
}

export type ScheduleConfig = 
  | Record<string, never>
  | SpecificDaysConfig
  | TimesPerWeekConfig
  | EveryXDaysConfig;

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  timezone: string;
  calendar_failure_threshold: number;
  /** Postgres `time`, read back as `HH:MM:SS`. */
  planner_work_start: string;
  /** Postgres `time`, read back as `HH:MM:SS`; always after `planner_work_start`. */
  planner_work_end: string;
  planner_auto_resolve: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
}

export interface Habit {
  id: string;
  user_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  type: HabitType;
  target_value: number | null;
  target_unit: string | null;
  increment_step?: number | null;
  /** When true, count/times_per_week habits keep counting past target instead of capping. */
  allow_over_target?: boolean;
  /** When true, a missed specific_days/every_x_days occurrence stays open until the next scheduled day. */
  carry_over: boolean;
  target_time?: string | null;
  tracker_positive_label?: string;
  tracker_negative_label?: string;
  tracker_mode?: TrackerMode;
  schedule_type: ScheduleType;
  schedule_config: ScheduleConfig;
  is_active: boolean;
  is_private?: boolean;
  created_at: string;
  updated_at: string;
}

export interface HabitCompletion {
  id: string;
  habit_id: string;
  completed_date: string;
  completed: boolean;
  value: number | null;
  input_text: string | null;
  input_image_url: string | null;
  created_at: string;
  submitted_at?: string;
  completed_at?: string | null;
  completed_time?: string | null;
  tracker_response?: boolean | null;
  note?: string | null;
  /** True when recorded after completed_date through a carry-over row. */
  completed_late: boolean;
}

export interface DayTask {
  id: string;
  user_id: string;
  name: string;
  task_date: string;
  type: DayTaskType;
  target_value: number | null;
  target_unit: string | null;
  current_value: number | null;
  completed_time: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  /** List task this day task was scheduled from; null for plain day tasks. */
  source_task_id: string | null;
  created_at: string;
  updated_at: string;
  /** Effective state snapshot used by selected-date views; not a day_tasks column. */
  state_date?: string;
  /** Per-entry note from the effective dated state; not a day_tasks column. */
  note?: string | null;
}

export interface DayTaskAssignmentEvent {
  id: string;
  task_id: string;
  user_id: string;
  assigned_date: string;
  effective_at: string;
  created_at: string;
}

export interface DayTaskState {
  id: string;
  task_id: string;
  user_id: string;
  state_date: string;
  current_value: number | null;
  completed_time: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  name: string;
  effort: number | null;
  due_date: string | null;
  tags: string[];
  priority: 'low' | 'normal' | 'high';
  rank: number;
  is_manually_ranked: boolean;
  note: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskItem {
  id: string;
  user_id: string;
  task_id: string;
  name: string;
  is_done: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface PushSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  last_used_at: string | null;
}

export interface ReminderDelivery {
  id: string;
  user_id: string;
  occurrence_key: string;
  offset_minutes: number;
  fire_at: string;
  delivered_at: string;
}

export interface TaskHistory {
  id: string;
  user_id: string;
  source: 'backlog' | 'day_task';
  action: 'deleted' | 'moved';
  name: string;
  snapshot: Record<string, unknown>;
  original_date: string | null;
  moved_to_date: string | null;
  created_at: string;
}

export interface Quote {
  id: string;
  user_id: string;
  excerpt: string;
  author: string | null;
  source: string | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface JournalEntry {
  id: string;
  user_id: string;
  entry_date: string;
  content_markdown: string | null;
  is_private?: boolean;
  created_at: string;
  updated_at: string;
}

export interface JournalAttachment {
  id: string;
  entry_id: string;
  type: AttachmentType;
  url: string;
  caption: string | null;
  position: number;
  created_at: string;
  original_filename?: string | null;
  entry_date?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
}

export interface JournalTemplate {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  content: string;
  is_favorite: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserBreak {
  id: string;
  user_id: string;
  start_date: string;
  end_date: string;
  label: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  user_id: string;
  title: string;
  body: string;
  type: NoteType;
  reminder_at: string | null;
  is_pinned: boolean;
  is_completed: boolean;
  is_dismissed: boolean;
  is_private?: boolean;
  created_at: string;
  updated_at: string;
}

export interface PrivacySettings {
  user_id: string;
  pin_hash: string | null;
  unlock_duration_minutes: number;
  failed_attempts: number;
  locked_until: string | null;
  updated_at: string;
}

export interface HabitWithCategory extends Habit {
  category: Category | null;
}

export interface HabitWithCompletions extends Habit {
  completions: HabitCompletion[];
}

export interface JournalEntryWithAttachments extends JournalEntry {
  attachments: JournalAttachment[];
}

export interface JournalListItem extends JournalEntry {
  journal_attachments?: Pick<JournalAttachment, 'id'>[];
}

export interface Database {
  public: {
    Tables: {
      task_history: {
        Row: TaskHistory;
        Insert: Omit<TaskHistory, 'id' | 'created_at'> & { id?: string; created_at?: string };
        Update: Partial<TaskHistory>;
        Relationships: [];
      };
      profiles: {
        Row: Profile;
        Insert: Omit<Profile, 'created_at' | 'updated_at' | 'calendar_failure_threshold' | 'planner_work_start' | 'planner_work_end' | 'planner_auto_resolve'> & {
          created_at?: string;
          updated_at?: string;
          calendar_failure_threshold?: number;
          planner_work_start?: string;
          planner_work_end?: string;
          planner_auto_resolve?: boolean;
        };
        Update: Partial<Omit<Profile, 'id' | 'created_at'>>;
        Relationships: [];
      };
      categories: {
        Row: Category;
        Insert: Omit<Category, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<Category, 'id' | 'user_id' | 'created_at'>>;
      };
      habits: {
        Row: Habit;
        Insert: Omit<Habit, 'id' | 'created_at' | 'updated_at' | 'carry_over'> & {
          id?: string;
          carry_over?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<Habit, 'id' | 'user_id' | 'created_at'>>;
      };
      habit_completions: {
        Row: HabitCompletion;
        Insert: Omit<HabitCompletion, 'id' | 'created_at' | 'completed_late'> & {
          id?: string;
          completed_late?: boolean;
          created_at?: string;
        };
        Update: Partial<Omit<HabitCompletion, 'id' | 'habit_id' | 'created_at'>>;
      };
      day_tasks: {
        Row: DayTask;
        Insert: Omit<DayTask, 'id' | 'created_at' | 'updated_at' | 'source_task_id'> & {
          id?: string;
          source_task_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<DayTask, 'id' | 'user_id' | 'created_at'>>;
      };
      day_task_assignment_events: {
        Row: DayTaskAssignmentEvent;
        Insert: Omit<DayTaskAssignmentEvent, 'id' | 'created_at'> & { id?: string; created_at?: string };
        Update: Partial<Omit<DayTaskAssignmentEvent, 'id' | 'task_id' | 'user_id' | 'created_at'>>;
      };
      day_task_states: {
        Row: DayTaskState;
        Insert: Omit<DayTaskState, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<DayTaskState, 'id' | 'task_id' | 'user_id' | 'created_at'>>;
      };
      tasks: {
        Row: Task;
        Insert: Omit<Task, 'id' | 'created_at' | 'updated_at' | 'rank' | 'is_manually_ranked' | 'due_date' | 'tags' | 'priority' | 'note' | 'completed_at'> & { id?: string; due_date?: string | null; tags?: string[]; priority?: Task['priority']; note?: string | null; completed_at?: string | null; rank?: number; is_manually_ranked?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Omit<Task, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      task_items: {
        Row: TaskItem;
        Insert: Omit<TaskItem, 'id' | 'created_at' | 'updated_at' | 'is_done' | 'position'> & { id?: string; is_done?: boolean; position?: number; created_at?: string; updated_at?: string };
        Update: Partial<Omit<TaskItem, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: PushSubscription;
        Insert: Omit<PushSubscription, 'id' | 'created_at' | 'last_used_at'> & { id?: string; created_at?: string; last_used_at?: string | null };
        Update: Partial<Omit<PushSubscription, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      reminder_deliveries: {
        Row: ReminderDelivery;
        Insert: Omit<ReminderDelivery, 'id' | 'delivered_at'> & { id?: string; delivered_at?: string };
        Update: Partial<Omit<ReminderDelivery, 'id' | 'user_id'>>;
        Relationships: [];
      };
      quotes: {
        Row: Quote;
        Insert: Omit<Quote, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<Quote, 'id' | 'user_id' | 'created_at'>>;
      };
      journal_entries: {
        Row: JournalEntry;
        Insert: Omit<JournalEntry, 'id' | 'created_at' | 'updated_at'> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<JournalEntry, 'id' | 'user_id' | 'created_at'>>;
      };
      journal_attachments: {
        Row: JournalAttachment;
        Insert: Omit<JournalAttachment, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<JournalAttachment, 'id' | 'entry_id' | 'created_at'>>;
      };
      journal_templates: {
        Row: JournalTemplate;
        Insert: Omit<JournalTemplate, 'id' | 'created_at' | 'updated_at'> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<JournalTemplate, 'id' | 'user_id' | 'created_at'>>;
      };
      user_breaks: {
        Row: UserBreak;
        Insert: Omit<UserBreak, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<UserBreak, 'id' | 'user_id' | 'created_at'>>;
      };
      notes: {
        Row: Note;
        Insert: Omit<Note, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<Note, 'id' | 'user_id' | 'created_at'>>;
      };
      privacy_settings: {
        Row: PrivacySettings;
        Insert: Omit<PrivacySettings, 'updated_at'> & { updated_at?: string };
        Update: Partial<Omit<PrivacySettings, 'user_id'>>;
      };
      planner_calendars: {
        Row: PlannerCalendar;
        Insert: Omit<PlannerCalendar, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerCalendar, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_events: {
        Row: PlannerEvent;
        Insert: Omit<PlannerEvent, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerEvent, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_event_exceptions: {
        Row: PlannerEventException;
        Insert: Omit<PlannerEventException, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerEventException, 'id' | 'user_id' | 'event_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_blocks: {
        Row: PlannerBlock;
        Insert: Omit<PlannerBlock, 'id' | 'is_all_day' | 'is_one_off' | 'created_at' | 'updated_at'> & { id?: string; is_all_day?: boolean; is_one_off?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerBlock, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_block_exceptions: {
        Row: PlannerBlockException;
        Insert: Omit<PlannerBlockException, 'id' | 'keep_in_place' | 'created_at' | 'updated_at'> & { id?: string; keep_in_place?: boolean; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerBlockException, 'id' | 'user_id' | 'block_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_log_templates: {
        Row: PlannerLogTemplate;
        Insert: Omit<PlannerLogTemplate, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerLogTemplate, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_log_weekday_defaults: {
        Row: PlannerLogWeekdayDefault;
        Insert: Omit<PlannerLogWeekdayDefault, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerLogWeekdayDefault, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_day_logs: {
        Row: PlannerDayLog;
        Insert: Omit<PlannerDayLog, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerDayLog, 'id' | 'user_id' | 'log_date' | 'created_at'>>;
        Relationships: [];
      };
      planner_external_connections: {
        Row: PlannerExternalConnection;
        Insert: Omit<PlannerExternalConnection, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerExternalConnection, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_external_calendars: {
        Row: PlannerExternalCalendar;
        Insert: Omit<PlannerExternalCalendar, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerExternalCalendar, 'id' | 'user_id' | 'connection_id' | 'created_at'>>;
        Relationships: [];
      };
      planner_external_events: {
        Row: PlannerExternalEvent;
        Insert: Omit<PlannerExternalEvent, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Omit<PlannerExternalEvent, 'id' | 'user_id' | 'connection_id' | 'external_calendar_id' | 'created_at'>>;
        Relationships: [];
      };
    };
    Functions: {
      day_task_completed_at: {
        Args: { p_as_of?: string; p_day_task_id: string }
        Returns: string | null
      }
      finish_backlog_promotion: {
        Args: { p_day_task_id: string; p_task_id: string }
        Returns: undefined
      }
      import_task_history: { Args: { p_rows: Json }; Returns: number }
      promote_backlog_task: {
        Args: {
          p_target_unit?: string
          p_target_value?: number
          p_task_date: string
          p_task_id: string
          p_type: Database["public"]["Enums"]["day_task_type"]
        }
        Returns: {
          completed_at: string | null
          completed_time: string | null
          created_at: string
          current_value: number | null
          id: string
          name: string
          source_task_id: string | null
          submitted_at: string | null
          target_unit: string | null
          target_value: number | null
          task_date: string
          type: Database["public"]["Enums"]["day_task_type"]
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "day_tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      purge_expired_task_history: { Args: never; Returns: undefined }
      purge_task_history: { Args: never; Returns: number }
      remove_privacy_pin: { Args: { p_pin: string }; Returns: boolean }
      reorder_list_tasks: { Args: { p_ordered_ids: string[] }; Returns: undefined }
      replace_task_history: { Args: { p_rows: Json }; Returns: number }
      restore_task_history: { Args: { p_id: string }; Returns: undefined }
      save_day_task_state: {
        Args: {
          p_completed_at: string | null
          p_completed_time: string | null
          p_current_value: number | null
          p_state_date: string
          p_submitted_at: string | null
          p_task_id: string
          p_today: string
        }
        Returns: Json
      }
      schedule_list_task: {
        Args: {
          p_target_unit?: string
          p_target_value?: number
          p_task_date: string
          p_task_id: string
          p_type: Database["public"]["Enums"]["day_task_type"]
        }
        Returns: DayTask
        SetofOptions: {
          from: "*"
          to: "day_tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_list_task_completed: {
        Args: { p_completed: boolean; p_task_id: string; p_today: string }
        Returns: undefined
      }
      seed_planner_defaults: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      set_privacy_pin: {
        Args: { p_duration?: number; p_pin: string }
        Returns: undefined
      }
      verify_privacy_pin: { Args: { p_pin: string }; Returns: boolean }
    }
    Enums: {
      habit_type: HabitType;
      schedule_type: ScheduleType;
      attachment_type: AttachmentType;
      note_type: NoteType;
      day_task_type: DayTaskType;
    };
  };
}
