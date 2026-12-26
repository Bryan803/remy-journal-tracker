'use server';

import { getUserClient } from '@/lib/auth/server-client';
import { scheduleSupportsCarryOver } from '@/lib/habits/carry-over';
import { scheduleConfigProblem } from '@/lib/habits/schedule-rules';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { revalidateApp } from '@/lib/revalidate-views';
import { CATEGORY_NAME_MAX, HABIT_DESCRIPTION_MAX, HABIT_NAME_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';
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
  increment_step?: number | null;
  allow_over_target?: boolean;
  carry_over?: boolean;
  is_private?: boolean;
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

function sanitizeString(str: any): string {
  if (typeof str !== 'string') return '';
  return str.replace(/[<>]/g, '').trim();
}

function lengthProblem(label: string, value: string | null | undefined, max: number): string | null {
  return value && value.length > max ? `${label} must be ${max} characters or fewer` : null;
}

function validateHabitImportData(
  habit: any,
  index: number
): { valid: boolean; error?: string; sanitized?: HabitImportData } {
  if (!habit || typeof habit !== 'object' || Array.isArray(habit)) {
    return { valid: false, error: `Habit ${index + 1}: must be a habit object` };
  }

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

  const scheduleProblem = scheduleConfigProblem(habit.schedule_type, habit.schedule_config);
  if (scheduleProblem) {
    return { valid: false, error: `Habit ${index + 1}: ${scheduleProblem}` };
  }

  const step = habit.type === 'count' ? habit.increment_step ?? 1 : null;
  if (step !== null && (!Number.isInteger(step) || step < 1 || step > 10000)) {
    return { valid: false, error: `Habit ${index + 1}: Increment step must be an integer from 1 to 10000.` };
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
    increment_step: step,
    allow_over_target: (habit.type === 'count' || habit.schedule_type === 'times_per_week') && habit.allow_over_target === true,
    carry_over: scheduleSupportsCarryOver(habit.schedule_type) && habit.carry_over === true,
    is_private: habit.is_private === true,
    tracker_positive_label: habit.type === 'tracker'
      ? sanitizeString(habit.tracker_positive_label) || 'Yes'
      : 'Yes',
    tracker_negative_label: habit.type === 'tracker'
      ? sanitizeString(habit.tracker_negative_label) || 'No'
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

  const tooLong =
    lengthProblem('Name', sanitized.name, HABIT_NAME_MAX) ??
    lengthProblem('Description', sanitized.description, HABIT_DESCRIPTION_MAX) ??
    lengthProblem('Unit', sanitized.target_unit, TRACKER_LABEL_MAX) ??
    lengthProblem('Tracker label', sanitized.tracker_positive_label, TRACKER_LABEL_MAX) ??
    lengthProblem('Tracker label', sanitized.tracker_negative_label, TRACKER_LABEL_MAX) ??
    lengthProblem('Category name', sanitized.category_name, CATEGORY_NAME_MAX);
  if (tooLong) return { valid: false, error: `Habit ${index + 1}: ${tooLong}` };

  return { valid: true, sanitized };
}

export async function importHabits(jsonData: string): Promise<ImportResult> {
  const { supabase, user } = await getUserClient();
  if (!user) {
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

  const privateUnlocked = await isPrivacyUnlocked();
  const categoryIds = new Map<string, string>();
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
    if (habit.is_private && !privateUnlocked) {
      errors.push(`Habit ${i + 1}: unlock Private to import a private habit`);
      skipped++;
      continue;
    }
    let finalName = habit.name;

    if (existingNames.has(habit.name.toLowerCase())) {
      let counter = 1;
      while (existingNames.has(`${habit.name} (${counter})`.toLowerCase())) {
        counter++;
      }
      finalName = `${habit.name} (${counter})`;
    }
    const renamedTooLong = lengthProblem('Name', finalName, HABIT_NAME_MAX);
    if (renamedTooLong) {
      errors.push(`Habit ${i + 1}: ${renamedTooLong} once a number is added to this duplicate name`);
      skipped++;
      continue;
    }

    existingNames.add(finalName.toLowerCase());

    let categoryId: string | null = (habit.category_name && categoryIds.get(habit.category_name)) || null;
    if (!categoryId && habit.category_name && habit.category_color) {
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
      if (categoryId) categoryIds.set(habit.category_name, categoryId);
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
        increment_step: habit.increment_step,
        allow_over_target: habit.allow_over_target,
        carry_over: habit.carry_over,
        is_private: habit.is_private,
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
