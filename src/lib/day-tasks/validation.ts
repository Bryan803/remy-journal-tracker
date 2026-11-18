import type { createClient } from '@/lib/supabase/server';
import { assertDateKey, dateKeyFromDate } from '@/lib/calendar-date';
import { TASK_NAME_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';
import type { DayTaskType, Profile } from '@/types/database';

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export const DAY_TASK_TYPES: readonly DayTaskType[] = ['yes_no', 'track', 'time'];

/** Rounds a track target to 2 dp and defaults the unit. Non-track types carry no target. */
function cleanTarget(type: DayTaskType, rawTarget: number | undefined, rawUnit: string | undefined) {
  const targetValue = rawTarget === undefined || rawTarget === null ? 0 : Math.round(Number(rawTarget) * 100) / 100;
  const validTarget = type !== 'track' || (Number.isFinite(targetValue) && targetValue > 0);
  const targetUnit = rawUnit?.trim() || 'times';
  return { targetValue, targetUnit, validTarget };
}

function assertUnitLength(targetUnit: string) {
  if (targetUnit.length > TRACKER_LABEL_MAX) {
    throw new Error(`Unit must be ${TRACKER_LABEL_MAX} characters or fewer`);
  }
}

/** Validates a day task's name, date and target (create and edit). */
export function validateDayTaskDefinition(input: { name: string; taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) {
  const name = input.name.trim();
  assertDateKey(input.taskDate);
  const { targetValue, targetUnit, validTarget } = cleanTarget(input.type, input.targetValue, input.targetUnit);
  if (!name || !validTarget) {
    throw new Error('Enter a name, date, and positive target for tracking tasks.');
  }
  if (name.length > TASK_NAME_MAX) {
    throw new Error(`Task name must be ${TASK_NAME_MAX} characters or fewer`);
  }
  assertUnitLength(targetUnit);
  return { name, targetValue, targetUnit };
}

/**
 * The name a list task's day copy gets: list names may be up to 200 characters, day task names up
 * to TASK_NAME_MAX. A longer name is cut to TASK_NAME_MAX characters in all, ending in '…'.
 */
export function dayTaskNameFrom(name: string) {
  if (name.length <= TASK_NAME_MAX) return name;
  // Cut on whole code points (and below the UTF-16 limit) so an emoji at the cut is never split in half.
  let cut = '';
  for (const char of name) {
    if (cut.length + char.length > TASK_NAME_MAX - 1) break;
    cut += char;
  }
  return `${cut.trimEnd()}…`;
}

/** Validates the date, type and target of a day task created from an existing (already named) list task. */
export function validateDayTaskSchedule(input: { taskDate: string; type: DayTaskType; targetValue?: number; targetUnit?: string }) {
  try { assertDateKey(input.taskDate); } catch { throw new Error('Choose a valid date.'); }
  if (!DAY_TASK_TYPES.includes(input.type)) throw new Error('Choose a task type.');
  const { targetValue, targetUnit, validTarget } = cleanTarget(input.type, input.targetValue, input.targetUnit);
  if (!validTarget) throw new Error('Tracking tasks need a positive target.');
  assertUnitLength(targetUnit);
  return { targetValue, targetUnit };
}

/** Today's date key in the user's profile time zone (UTC when unset). */
export async function profileTodayKey(supabase: ServerClient, userId: string) {
  const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  return dateKeyFromDate(new Date(), (profile as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC');
}
