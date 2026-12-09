export interface PlannerPreferences {
  /** Start of the daily working window, `HH:MM` in the profile time zone. */
  workStart: string;
  /** End of the daily working window, `HH:MM`, always after `workStart`. */
  workEnd: string;
  autoResolve: boolean;
}

export interface PlannerPreferencesRow {
  planner_work_start: string | null;
  planner_work_end: string | null;
  planner_auto_resolve: boolean | null;
}

export const DEFAULT_PLANNER_PREFERENCES: PlannerPreferences = Object.freeze({
  workStart: '07:00',
  workEnd: '22:00',
  autoResolve: false,
});

export const WORKING_HOURS_STEP_MINUTES = 5;
export const PLANNER_PREFERENCES_COLUMNS = 'planner_work_start, planner_work_end, planner_auto_resolve';

const HOUR_MINUTE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function minutesOf(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

/** Returns the user-facing error for an invalid working window, or null when it is valid. */
export function validateWorkingHours(start: unknown, end: unknown): string | null {
  if (typeof start !== 'string' || typeof end !== 'string' || !HOUR_MINUTE.test(start) || !HOUR_MINUTE.test(end)) {
    return 'Enter a valid time.';
  }
  const startMinutes = minutesOf(start);
  const endMinutes = minutesOf(end);
  if (startMinutes % WORKING_HOURS_STEP_MINUTES !== 0 || endMinutes % WORKING_HOURS_STEP_MINUTES !== 0) {
    return 'Times must use 5-minute steps.';
  }
  if (endMinutes <= startMinutes) return 'End must be after start.';
  return null;
}

/** Postgres `time` arrives as `HH:MM:SS`; anything missing or malformed falls back to the defaults. */
export function plannerPreferencesFromRow(row: Partial<PlannerPreferencesRow> | null | undefined): PlannerPreferences {
  const workStart = row?.planner_work_start?.slice(0, 5);
  const workEnd = row?.planner_work_end?.slice(0, 5);
  const hours = validateWorkingHours(workStart, workEnd) === null
    ? { workStart: workStart as string, workEnd: workEnd as string }
    : { workStart: DEFAULT_PLANNER_PREFERENCES.workStart, workEnd: DEFAULT_PLANNER_PREFERENCES.workEnd };
  return { ...hours, autoResolve: row?.planner_auto_resolve === true };
}
