import { describe, expect, it } from 'vitest';
import { firstPlannerHabitDate, planBlockSave, type BlockEditorForm } from '@/lib/planner/block-editor';
import type { Habit } from '@/types/database';
import type { PlannerBlock } from '@/types/planner';

const form: BlockEditorForm = { date: '2026-10-28', time: '21:30', duration: 45, reminders: [10, 0], weekdays: [1, 3, 5] };
const block = { id: 'block-1', start_date: '2026-10-01' } as PlannerBlock;

describe('planBlockSave', () => {
  it('uses the form date when converting a series to one-off', () => {
    expect(planBlockSave({ type: 'habit', id: 'h1' }, { ...form, isOneOff: true }, { block, originalDate: form.date, scope: 'series' })).toMatchObject({ input: { startDate: form.date } });
  });
  it('moves all-day occurrences without freezing time or duration', () => {
    expect(planBlockSave({ type: 'habit', id: 'h1' }, form, { block: { ...block, is_all_day: true }, originalDate: '2026-10-27', scope: 'occurrence' })).toMatchObject({ input: { movedDate: form.date, startTime: null, durationMinutes: null } });
  });
  it('names the first due date after an off-day repeat anchor', () => {
    const habit = { created_at: '2026-10-01T00:00:00Z', schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } } as Habit;
    expect(firstPlannerHabitDate(habit, '2026-10-27', 'UTC')).toBe('2026-10-28');
    expect(firstPlannerHabitDate({ ...habit, schedule_type: 'times_per_week', schedule_config: { times: 2 } }, '2026-10-27', 'UTC', [4, 6])).toBe('2026-10-29');
  });
  it('updates one-off habits directly and preserves their flag', () => {
    expect(planBlockSave({ type: 'habit', id: 'h1' }, form, { block: { ...block, is_one_off: true }, originalDate: form.date, scope: 'occurrence' })).toMatchObject({ action: 'update', input: { isOneOff: true, startDate: form.date } });
  });
  it('refuses changing all-day for one repeating occurrence', () => {
    expect(() => planBlockSave({ type: 'habit', id: 'h1' }, { ...form, isAllDay: true }, { block, originalDate: form.date, scope: 'occurrence' })).toThrow(/All future times/);
  });
  it('creates a new block from the form', () => {
    expect(planBlockSave({ type: 'habit', id: 'h1' }, form)).toEqual({
      action: 'create',
      input: { sourceType: 'habit', sourceId: 'h1', startDate: '2026-10-28', startTime: '21:30', durationMinutes: 45, reminderOffsets: [10, 0], quotaWeekdays: [1, 3, 5] },
    });
  });

  it('updates a habit series with every field but keeps the series start date', () => {
    const plan = planBlockSave({ type: 'habit', id: 'h1' }, form, { block, originalDate: '2026-10-27', scope: 'series' });
    expect(plan).toMatchObject({ action: 'update', id: 'block-1', input: { startDate: '2026-10-01', reminderOffsets: [10, 0], quotaWeekdays: [1, 3, 5], startTime: '21:30', durationMinutes: 45 } });
  });

  it('writes a one-time exception with only date, time and duration', () => {
    expect(planBlockSave({ type: 'habit', id: 'h1' }, form, { block, originalDate: '2026-10-27', scope: 'occurrence' })).toEqual({
      action: 'exception', id: 'block-1', originalDate: '2026-10-27', input: { movedDate: '2026-10-28', startTime: '21:30', durationMinutes: 45 },
    });
    expect(planBlockSave({ type: 'habit', id: 'h1' }, { ...form, date: '2026-10-27' }, { block, originalDate: '2026-10-27', scope: 'occurrence' }))
      .toMatchObject({ input: { movedDate: null } });
  });

  it('always updates a task session directly, including its date', () => {
    expect(planBlockSave({ type: 'task', id: 't1' }, form, { block, originalDate: '2026-10-27', scope: 'occurrence' }))
      .toMatchObject({ action: 'update', id: 'block-1', input: { sourceType: 'task', startDate: '2026-10-28', reminderOffsets: [10, 0] } });
  });
});
