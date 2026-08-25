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
