'use server';

import { actionError } from '@/lib/action-error';
import { getClaimsClient, getUserClient } from '@/lib/auth/server-client';
import { backupReader } from '@/lib/backup/server';
import { guardFormula } from '@/lib/csv';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { selectAllPages } from '@/lib/supabase/paging';

interface ExportResult<T> {
  data: T | null;
  error: Error | null;
}

interface HabitExportData {
  name: string;
  description: string | null;
  type: string;
  target_value: number | null;
  target_unit: string | null;
  increment_step: number | null;
  allow_over_target: boolean;
  carry_over: boolean;
  is_private: boolean;
  target_time: string | null;
  tracker_positive_label: string | null;
  tracker_negative_label: string | null;
  tracker_mode: string;
  schedule_type: string;
  schedule_config: any;
  category_name: string | null;
  category_color: string | null;
  is_active: boolean;
  created_at: string;
}

interface JournalExportData {
  date: string;
  content: string | null;
  attachments: Array<{
    type: string;
    url: string;
    caption: string | null;
  }>;
  created_at: string;
  updated_at: string;
}

interface PlannerExportData {
  version: 2;
  exported_at: string;
  calendars: unknown[];
  events: unknown[];
  event_exceptions: unknown[];
  blocks: unknown[];
  block_exceptions: unknown[];
  log_templates: unknown[];
  log_weekday_defaults: unknown[];
  day_logs: unknown[];
  external_connections: unknown[];
  external_calendars: unknown[];
  external_events: unknown[];
}

/** Owner-scoped Planner JSON backup. IDs are retained so relationships remain reconstructable. */
export async function exportPlanner(): Promise<ExportResult<PlannerExportData>> {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const includePrivate = await isPrivacyUnlocked();
  const reader = backupReader(supabase, userId, includePrivate);
  const external = async (table: string, columns = '*') => {
    const { data, error } = await selectAllPages<any>((from, to) =>
      supabase.from(table).select(columns).eq('user_id', userId).order('id').range(from, to));
    if (error) throw new Error(error.message);
    return data;
  };
  try {
    const [calendars, events, eventExceptions, blocks, blockExceptions, logTemplates, logWeekdayDefaults, dayLogs, externalConnections, externalCalendars, externalEvents] = await Promise.all([
      ...[
        'planner_calendars', 'planner_events', 'planner_event_exceptions', 'planner_blocks',
        'planner_block_exceptions', 'planner_log_templates', 'planner_log_weekday_defaults', 'planner_day_logs',
      ].map((table) => reader.visible(table)),
      external('planner_external_connections', 'id,user_id,provider,provider_account_id,account_email,account_name,scopes,status,last_sync_at,last_error,created_at,updated_at'),
      external('planner_external_calendars'),
      external('planner_external_events'),
    ]);
    const visibleCalendars = externalCalendars.filter((calendar) => includePrivate || calendar.is_private !== true);
    const calendarIds = new Set(visibleCalendars.map((calendar) => calendar.id));
    return {
      data: {
        version: 2,
        exported_at: new Date().toISOString(),
        calendars, events, event_exceptions: eventExceptions,
        blocks, block_exceptions: blockExceptions, log_templates: logTemplates,
        log_weekday_defaults: logWeekdayDefaults, day_logs: dayLogs,
        external_connections: externalConnections, external_calendars: visibleCalendars,
        external_events: externalEvents.filter((event) => includePrivate || (event.is_private !== true && calendarIds.has(event.external_calendar_id))),
      },
      error: null,
    };
  } catch (error) {
    return { data: null, error: actionError(error) };
  }
}

/**
 * Export all user habits as JSON
 * Includes habit details, categories, and schedule configuration
 */
export async function exportHabits(): Promise<ExportResult<HabitExportData[]>> {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

  const includePrivate = await isPrivacyUnlocked();
  const { data: habits, error } = await selectAllPages<any>((from, to) => supabase
    .from('habits')
    .select(
      `
      *,
      categories (
        name,
        color
      )
    `
    )
    .eq('user_id', user.id)
    .order('created_at')
    .order('id')
    .range(from, to));

  if (error) {
    return { data: null, error: actionError(error.message) };
  }

  // Transform data to export format (exclude user_id and internal ids)
  const exportData: HabitExportData[] = habits.filter((habit) => includePrivate || habit.is_private !== true).map((habit) => ({
    name: habit.name,
    description: habit.description,
    type: habit.type,
    target_value: habit.target_value,
    target_unit: habit.target_unit,
    increment_step: habit.increment_step ?? null,
    allow_over_target: habit.allow_over_target ?? false,
    carry_over: habit.carry_over ?? false,
    is_private: habit.is_private ?? false,
    target_time: habit.target_time ?? null,
    tracker_positive_label: habit.tracker_positive_label ?? null,
    tracker_negative_label: habit.tracker_negative_label ?? null,
    tracker_mode: habit.tracker_mode ?? 'choice',
    schedule_type: habit.schedule_type,
    schedule_config: habit.schedule_config,
    category_name: habit.categories?.name || null,
    category_color: habit.categories?.color || null,
    is_active: habit.is_active,
    created_at: habit.created_at,
  }));

  return { data: exportData, error: null };
}

/**
 * Export all habit completions as CSV format
 * Includes habit name, date, completion status, value, and input data
 */
export async function exportCompletions(): Promise<ExportResult<string>> {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

  const includePrivate = await isPrivacyUnlocked();
  // Get all completions with habit names
  const { data: completions, error } = await selectAllPages<any>((from, to) => supabase
    .from('habit_completions')
    .select(
      `
      *,
      habits!inner (
        user_id,
        name,
        is_private
      )
    `
    )
    .eq('habits.user_id', user.id)
    .order('completed_date')
    .order('id')
    .range(from, to));

  if (error) {
    return { data: null, error: actionError(error.message) };
  }

  // Convert to CSV format
  const csvHeaders = [
    'Habit Name',
    'Date',
    'Completed',
    'Value',
    'Input Text',
    'Input Image URL',
    'Submitted At',
    'Completed At',
    'Tracker Response',
    'Note',
  ].join(',');

  const textCell = (text: string | null | undefined) => `"${guardFormula(text ?? '').replace(/"/g, '""')}"`;
  const csvRows = completions.filter((completion) => includePrivate || completion.habits.is_private !== true).map((completion) => {
    return [
      textCell(completion.habits.name),
      completion.completed_date,
      completion.completed,
      completion.value ?? '',
      textCell(completion.input_text),
      textCell(completion.input_image_url),
      completion.submitted_at || completion.created_at,
      completion.completed_at || '',
      completion.tracker_response ?? '',
      textCell(completion.note),
    ].join(',');
  });

  const csvContent = [csvHeaders, ...csvRows].join('\n');

  return { data: csvContent, error: null };
}

/**
 * Export all journal entries as JSON
 * Includes entry content, date, and attachment metadata (URLs only, not actual files)
 */
export async function exportJournal(): Promise<
  ExportResult<JournalExportData[]>
> {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

  const includePrivate = await isPrivacyUnlocked();
  const { data: entries, error } = await selectAllPages<any>((from, to) => supabase
    .from('journal_entries')
    .select(
      `
      *,
      journal_attachments (
        type,
        url,
        caption,
        position
      )
    `
    )
    .eq('user_id', user.id)
    .order('entry_date')
    .order('id')
    .range(from, to));

  if (error) {
    return { data: null, error: actionError(error.message) };
  }

  // Transform data to export format
  const exportData: JournalExportData[] = entries.filter((entry) => includePrivate || entry.is_private !== true).map((entry) => ({
    date: entry.entry_date,
    content: entry.content_markdown,
    attachments: (entry.journal_attachments || [])
      .sort((a: any, b: any) => a.position - b.position)
      .map((att: any) => ({
        type: att.type,
        url: att.url,
        caption: att.caption,
      })),
    created_at: entry.created_at,
    updated_at: entry.updated_at,
  }));

  return { data: exportData, error: null };
}
