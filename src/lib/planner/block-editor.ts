import type { PlannerBlockInput } from '@/actions/planner';
import type { PlannerBlock } from '@/types/planner';
import type { Habit } from '@/types/database';
import { addCalendarDays, calendarDaysBetween, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { isHabitAvailableOnDate } from '@/lib/habits/schedule-rules';

/** Which action the planner block editor should call for the current form. Pure so the routing is testable. */
export type BlockEditScope = 'occurrence' | 'series';

export interface BlockEditorForm {
  date: string;
  time: string;
  duration: number;
  reminders: number[];
  weekdays: number[];
  isAllDay?: boolean;
  isOneOff?: boolean;
}

type BlockSavePlan =
  | { action: 'create'; input: PlannerBlockInput }
  | { action: 'update'; id: string; input: PlannerBlockInput }
  | { action: 'exception'; id: string; originalDate: string; input: { movedDate: string | null; startTime: string | null; durationMinutes: number | null } };

export function planBlockSave(
  source: { type: 'task' | 'habit'; id: string },
  form: BlockEditorForm,
  existing?: { block: PlannerBlock; originalDate: string; scope: BlockEditScope },
): BlockSavePlan {
  const input = (startDate: string): PlannerBlockInput => ({
    sourceType: source.type, sourceId: source.id, startDate, startTime: form.time,
    durationMinutes: form.duration, reminderOffsets: form.reminders, quotaWeekdays: form.weekdays,
    ...(form.isAllDay !== undefined || existing?.block.is_all_day ? { isAllDay: form.isAllDay ?? existing?.block.is_all_day, ...((form.isAllDay ?? existing?.block.is_all_day) ? { startTime: '00:00', durationMinutes: 1440 } : {}) } : {}),
    ...(form.isOneOff !== undefined || existing?.block.is_one_off ? { isOneOff: form.isOneOff ?? existing?.block.is_one_off } : {}),
  });
  if (!existing) return { action: 'create', input: input(form.date) };
  // Task sessions are single blocks: always edit the block itself, including its date.
  if (source.type === 'task' || existing.block.is_one_off) return { action: 'update', id: existing.block.id, input: input(form.date) };
  if (existing.scope === 'series') {
    // A habit block repeats from its own start date; editing "all future times" must not move that anchor.
    return { action: 'update', id: existing.block.id, input: input(form.isOneOff ? form.date : existing.block.start_date) };
  }
  if (form.isAllDay !== undefined && form.isAllDay !== Boolean(existing.block.is_all_day)) throw new Error('Choose “All future times” to change all-day.');
  return {
    action: 'exception', id: existing.block.id, originalDate: existing.originalDate,
    input: { movedDate: form.date === existing.originalDate ? null : form.date, startTime: existing.block.is_all_day ? null : form.time, durationMinutes: existing.block.is_all_day ? null : form.duration },
  };
}

/** First repeat date, including preferred weekdays for a weekly quota. */
export function firstPlannerHabitDate(habit: Habit, startDate: string, timeZone: string, quotaWeekdays: readonly number[] = []): string | null {
  const first = dateKeyFromTimestamp(habit.created_at, timeZone);
  let date = startDate > first ? startDate : first;
  if (habit.schedule_type === 'every_x_days') {
    const { interval, start_date: anchor } = habit.schedule_config as { interval: number; start_date: string };
    if (!Number.isInteger(interval) || interval < 1 || !anchor) return null;
    const difference = Math.max(0, calendarDaysBetween(anchor, date));
    return addCalendarDays(anchor, Math.ceil(difference / interval) * interval);
  }
  for (let i = 0; i < 7; i++, date = addCalendarDays(date, 1)) {
    if (isHabitAvailableOnDate(habit, date, timeZone) && (habit.schedule_type !== 'times_per_week' || quotaWeekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()))) return date;
  }
  return null;
}
