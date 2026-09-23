'use server';

import { createClient } from '@/lib/supabase/server';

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

export interface PlannerExportData {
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
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const tableNames = [
    'planner_calendars', 'planner_events', 'planner_event_exceptions', 'planner_blocks',
    'planner_block_exceptions', 'planner_log_templates', 'planner_log_weekday_defaults', 'planner_day_logs',
  ] as const;
  const [results, externalConnections, externalCalendars, externalEvents] = await Promise.all([
    Promise.all(tableNames.map((table) => supabase.from(table).select('*').eq('user_id', userId))),
    supabase.from('planner_external_connections').select('id,user_id,provider,provider_account_id,account_email,account_name,scopes,status,last_sync_at,last_error,created_at,updated_at').eq('user_id', userId),
    supabase.from('planner_external_calendars').select('*').eq('user_id', userId),
    supabase.from('planner_external_events').select('*').eq('user_id', userId),
  ]);
  const error = results.find((result) => result.error)?.error ?? externalConnections.error ?? externalCalendars.error ?? externalEvents.error;
  if (error) return { data: null, error };
  return {
    data: {
      version: 2,
      exported_at: new Date().toISOString(),
      calendars: results[0].data ?? [], events: results[1].data ?? [], event_exceptions: results[2].data ?? [],
      blocks: results[3].data ?? [], block_exceptions: results[4].data ?? [], log_templates: results[5].data ?? [],
      log_weekday_defaults: results[6].data ?? [], day_logs: results[7].data ?? [],
      external_connections: externalConnections.data ?? [], external_calendars: externalCalendars.data ?? [],
      external_events: externalEvents.data ?? [],
    },
    error: null,
  };
}

/**
 * Export all user habits as JSON
 * Includes habit details, categories, and schedule configuration
 */
export async function exportHabits(): Promise<ExportResult<HabitExportData[]>> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data: habits, error } = await supabase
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
    .order('created_at');

  if (error) {
    return { data: null, error };
  }

  // Transform data to export format (exclude user_id and internal ids)
  const exportData: HabitExportData[] = (habits || []).map((habit: any) => ({
    name: habit.name,
    description: habit.description,
    type: habit.type,
    target_value: habit.target_value,
    target_unit: habit.target_unit,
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
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  // Get all completions with habit names
  const { data: completions, error } = await supabase
    .from('habit_completions')
    .select(
      `
      *,
      habits!inner (
        user_id,
        name
      )
    `
    )
    .eq('habits.user_id', user.id)
    .order('completed_date');

  if (error) {
    return { data: null, error };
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

  const csvRows = (completions || []).map((completion: any) => {
    return [
      `"${(completion.habits.name || '').replace(/"/g, '""')}"`,
      completion.completed_date,
      completion.completed,
      completion.value ?? '',
      `"${(completion.input_text || '').replace(/"/g, '""')}"`,
      completion.input_image_url || '',
      completion.submitted_at || completion.created_at,
      completion.completed_at || '',
      completion.tracker_response === null ? '' : completion.tracker_response,
      `"${(completion.note || '').replace(/"/g, '""')}"`,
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
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data: entries, error } = await supabase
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
    .order('entry_date');

  if (error) {
    return { data: null, error };
  }

  // Transform data to export format
  const exportData: JournalExportData[] = (entries || []).map((entry: any) => ({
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
