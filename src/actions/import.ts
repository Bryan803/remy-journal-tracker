'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidateApp } from '@/lib/revalidate-views';
import type { HabitType, ScheduleType, ScheduleConfig, TrackerMode } from '@/types/database';

interface ImportResult {
  success: boolean;
  imported: number;
  skipped: number;
  errors: string[];
}

interface HabitImportData {
  name: string;
  description?: string | null;
  type: HabitType;
  target_value?: number | null;
  target_unit?: string | null;
  target_time?: string | null;
  tracker_positive_label?: string | null;
  tracker_negative_label?: string | null;
  tracker_mode?: TrackerMode;
  schedule_type: ScheduleType;
  schedule_config: ScheduleConfig;
  category_name?: string | null;
  category_color?: string | null;
  is_active?: boolean;
}

const VALID_HABIT_TYPES: HabitType[] = ['yes_no', 'tracker', 'count', 'timed', 'time', 'input'];
const VALID_SCHEDULE_TYPES: ScheduleType[] = [
  'daily',
  'specific_days',
  'times_per_week',
  'every_x_days',
];

function validateHabitType(type: any): type is HabitType {
  return VALID_HABIT_TYPES.includes(type);
}

function validateScheduleType(type: any): type is ScheduleType {
  return VALID_SCHEDULE_TYPES.includes(type);
}

function validateScheduleConfig(
  scheduleType: ScheduleType,
  config: any
): { valid: boolean; error?: string } {
  if (scheduleType === 'daily') {
    return { valid: true };
  }

  if (scheduleType === 'specific_days') {
    if (!config.days || !Array.isArray(config.days)) {
      return { valid: false, error: 'specific_days requires days array' };
    }
    if (
      !config.days.every((d: any) => typeof d === 'number' && d >= 0 && d <= 6)
    ) {
      return { valid: false, error: 'days must be numbers 0-6' };
    }
    return { valid: true };
  }

  if (scheduleType === 'times_per_week') {
    if (!config.times || typeof config.times !== 'number' || config.times < 1) {
      return { valid: false, error: 'times_per_week requires times > 0' };
    }
    return { valid: true };
  }

  if (scheduleType === 'every_x_days') {
    if (
      !config.interval ||
      typeof config.interval !== 'number' ||
      config.interval < 1
    ) {
      return { valid: false, error: 'every_x_days requires interval > 0' };
    }
    if (!config.start_date || typeof config.start_date !== 'string') {
      return { valid: false, error: 'every_x_days requires start_date string' };
    }
    return { valid: true };
  }

  return { valid: false, error: 'Unknown schedule type' };
}

function sanitizeString(str: any): string {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[<>\"\'&]/g, '')
    .trim()
    .slice(0, 500);
}

function validateHabitImportData(
  habit: any,
  index: number
): { valid: boolean; error?: string; sanitized?: HabitImportData } {
  if (
    !habit.name ||
    typeof habit.name !== 'string' ||
    habit.name.trim().length === 0
  ) {
    return { valid: false, error: `Habit ${index + 1}: name is required` };
  }

  if (!validateHabitType(habit.type)) {
    return {
      valid: false,
      error: `Habit ${index + 1}: invalid type "${habit.type}"`,
    };
  }

  if (!validateScheduleType(habit.schedule_type)) {
    return {
      valid: false,
      error: `Habit ${index + 1}: invalid schedule_type "${habit.schedule_type}"`,
    };
  }

  const scheduleValidation = validateScheduleConfig(
    habit.schedule_type,
    habit.schedule_config || {}
  );
  if (!scheduleValidation.valid) {
    return {
      valid: false,
      error: `Habit ${index + 1}: ${scheduleValidation.error}`,
    };
  }

  const sanitized: HabitImportData = {
    name: sanitizeString(habit.name),
    description: habit.description ? sanitizeString(habit.description) : null,
    type: habit.type,
    target_value:
      typeof habit.target_value === 'number' ? habit.target_value : null,
    target_unit: habit.target_unit ? sanitizeString(habit.target_unit) : null,
    target_time:
      habit.type === 'time' &&
      /^\d{2}:\d{2}(:\d{2})?$/.test(habit.target_time ?? '')
        ? habit.target_time.slice(0, 5)
        : null,
    tracker_positive_label: habit.type === 'tracker'
      ? sanitizeString(habit.tracker_positive_label || 'Yes').slice(0, 80) || 'Yes'
      : 'Yes',
    tracker_negative_label: habit.type === 'tracker'
      ? sanitizeString(habit.tracker_negative_label || 'No').slice(0, 80) || 'No'
      : 'No',
    tracker_mode: habit.type === 'tracker' && habit.tracker_mode === 'number' ? 'number' : 'choice',
    schedule_type: habit.schedule_type,
    schedule_config: habit.schedule_config || {},
    category_name: habit.category_name
      ? sanitizeString(habit.category_name)
      : null,
    category_color: habit.category_color
      ? sanitizeString(habit.category_color)
      : null,
    is_active: typeof habit.is_active === 'boolean' ? habit.is_active : true,
  };

  return { valid: true, sanitized };
}

export async function importHabits(jsonData: string): Promise<ImportResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      imported: 0,
      skipped: 0,
      errors: ['Unauthorized'],
    };
  }

  let habitsToImport: any[];
  try {
    habitsToImport = JSON.parse(jsonData);
  } catch {
    return {
      success: false,
      imported: 0,
      skipped: 0,
      errors: ['Invalid JSON format'],
    };
  }

  if (!Array.isArray(habitsToImport)) {
    return {
      success: false,
      imported: 0,
      skipped: 0,
      errors: ['JSON must be an array of habits'],
    };
  }

  const { data: existingHabits } = await supabase
    .from('habits')
    .select('name')
    .eq('user_id', user.id);

  const existingNames = new Set(
    (existingHabits || []).map((h: any) => h.name.toLowerCase())
  );

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < habitsToImport.length; i++) {
    const validation = validateHabitImportData(habitsToImport[i], i);

    if (!validation.valid || !validation.sanitized) {
      errors.push(validation.error || `Habit ${i + 1}: validation failed`);
      skipped++;
      continue;
    }

    const habit = validation.sanitized;
    let finalName = habit.name;

    if (existingNames.has(habit.name.toLowerCase())) {
      let counter = 1;
      while (existingNames.has(`${habit.name} (${counter})`.toLowerCase())) {
        counter++;
      }
      finalName = `${habit.name} (${counter})`;
    }

    existingNames.add(finalName.toLowerCase());

    let categoryId: string | null = null;
    if (habit.category_name && habit.category_color) {
      const { data: existingCategory } = await supabase
        .from('categories')
        .select('id')
        .eq('user_id', user.id)
        .eq('name', habit.category_name)
        .maybeSingle();

      if (existingCategory) {
        categoryId = (existingCategory as any).id;
      } else {
        const { data: newCategory, error: categoryError } = await (
          supabase as any
        )
          .from('categories')
          .insert({
            user_id: user.id,
            name: habit.category_name,
            color: habit.category_color,
          })
          .select()
          .single();

        if (!categoryError && newCategory) {
          categoryId = newCategory.id;
        }
      }
    }

    const { error: insertError } = await (supabase as any)
      .from('habits')
      .insert({
        user_id: user.id,
        name: finalName,
        description: habit.description,
        type: habit.type,
        target_value: habit.target_value,
        target_unit: habit.target_unit,
        target_time: habit.target_time,
        tracker_positive_label: habit.tracker_positive_label,
        tracker_negative_label: habit.tracker_negative_label,
        tracker_mode: habit.tracker_mode,
        schedule_type: habit.schedule_type,
        schedule_config: habit.schedule_config,
        category_id: categoryId,
        is_active: habit.is_active,
      });

    if (insertError) {
      errors.push(`Habit ${i + 1} (${habit.name}): ${insertError.message}`);
      skipped++;
    } else {
      imported++;
    }
  }

  if (imported > 0) revalidateApp();
  return {
    success: errors.length === 0,
    imported,
    skipped,
    errors,
  };
}
