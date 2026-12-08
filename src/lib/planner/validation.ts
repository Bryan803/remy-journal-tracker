import { assertDateKey } from '@/lib/calendar-date';
import type { PlannerLogField, PlannerLogValue, PlannerRecurrenceRule } from '@/types/planner';

export const PLANNER_COLOR_TOKENS = ['sage', 'forest', 'sky', 'blue', 'violet', 'rose', 'amber', 'clay'] as const;

export function requireText(value: unknown, label: string, maxLength: number) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw new Error(`${label} must be ${maxLength} characters or fewer.`);
  return trimmed;
}

export function optionalText(value: unknown, label: string, maxLength: number) {
  if (value === null || value === undefined || value === '') return null;
  return requireText(value, label, maxLength);
}

export function validateTime(value: unknown, required = true) {
  if (!value && !required) return null;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) throw new Error('Enter a valid time.');
  return value.slice(0, 5);
}

export function validateDate(value: unknown) {
  if (typeof value !== 'string') throw new Error('Enter a valid date.');
  assertDateKey(value);
  return value;
}

export const PLANNER_DURATION_STEP_MINUTES = 5;

/** Planner durations: whole minutes in 5-minute steps, from 5 up to `maxMinutes`. Mirrors the database CHECKs. */
export function validateDurationMinutes(value: unknown, maxMinutes: number) {
  const duration = Number(value);
  if (!Number.isInteger(duration) || duration < PLANNER_DURATION_STEP_MINUTES || duration > maxMinutes || duration % PLANNER_DURATION_STEP_MINUTES !== 0) {
    throw new Error('Duration must use 5-minute steps.');
  }
  return duration;
}

export function validateReminderOffsets(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Reminder offsets must be a list.');
  const offsets = [...new Set(value.map(Number))];
  if (offsets.length > 8 || offsets.some((item) => !Number.isInteger(item) || item < -1440 || item > 525_600)) throw new Error('Reminder offsets are invalid.');
  return offsets.sort((a, b) => a - b);
}

export function validateRecurrence(value: unknown): PlannerRecurrenceRule | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Recurrence is invalid.');
  const rule = value as PlannerRecurrenceRule;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.frequency)) throw new Error('Recurrence frequency is invalid.');
  const weekdays = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  if (rule.byWeekday?.some((day) => !weekdays.includes(day))) throw new Error('Recurrence weekday is invalid.');
  if (rule.byOrdinalWeekday?.some((item) => !weekdays.includes(item.weekday))) throw new Error('Recurrence ordinal weekday is invalid.');
  if (rule.count && rule.until) throw new Error('Recurrence can end by count or date, not both.');
  return structuredClone(rule);
}

export function validateLogFields(value: unknown): PlannerLogField[] {
  if (!Array.isArray(value) || value.length > 40) throw new Error('A template may contain up to 40 fields.');
  const ids = new Set<string>();
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new Error('Template field is invalid.');
    const field = raw as PlannerLogField;
    const id = requireText(field.id, 'Field identifier', 80);
    if (ids.has(id)) throw new Error('Field identifiers must be unique.');
    ids.add(id);
    const type = field.type;
    if (!['short_text', 'long_text', 'number', 'time', 'checkbox', 'rating', 'single_choice'].includes(type)) throw new Error('Field type is invalid.');
    const options = type === 'single_choice' ? (field.options ?? []).map((item) => requireText(item, 'Choice', 80)) : undefined;
    if (type === 'single_choice' && (!options?.length || options.length > 20)) throw new Error('Single-choice fields need 1 to 20 options.');
    return { id, label: requireText(field.label, 'Field label', 120), type, required: Boolean(field.required), ...(options ? { options } : {}) };
  });
}

export function validateLogValues(fields: PlannerLogField[], value: unknown): Record<string, PlannerLogValue> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Log values are invalid.');
  const raw = value as Record<string, unknown>;
  const result: Record<string, PlannerLogValue> = {};
  for (const field of fields) {
    const item = raw[field.id] ?? null;
    if (field.required && (item === null || item === '')) throw new Error(`${field.label} is required.`);
    if (item === null || item === '') { result[field.id] = null; continue; }
    if (field.type === 'checkbox') {
      if (typeof item !== 'boolean') throw new Error(`${field.label} must be checked or unchecked.`);
      result[field.id] = item;
    } else if (field.type === 'number') {
      const number = Number(item);
      if (!Number.isFinite(number)) throw new Error(`${field.label} must be a number.`);
      result[field.id] = number;
    } else if (field.type === 'rating') {
      const number = Number(item);
      if (!Number.isInteger(number) || number < 1 || number > 5) throw new Error(`${field.label} must be from 1 to 5.`);
      result[field.id] = number;
    } else if (field.type === 'time') {
      result[field.id] = validateTime(item);
    } else if (field.type === 'single_choice') {
      if (typeof item !== 'string' || !field.options?.includes(item)) throw new Error(`${field.label} has an invalid choice.`);
      result[field.id] = item;
    } else {
      result[field.id] = requireText(item, field.label, field.type === 'short_text' ? 300 : 5000);
    }
  }
  return result;
}
