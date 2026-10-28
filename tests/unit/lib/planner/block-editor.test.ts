import { describe, expect, it } from 'vitest';
import { planBlockSave, type BlockEditorForm } from '@/lib/planner/block-editor';
import type { PlannerBlock } from '@/types/planner';

const form: BlockEditorForm = { date: '2026-10-28', time: '21:30', duration: 45, reminders: [10, 0], weekdays: [1, 3, 5] };
const block = { id: 'block-1', start_date: '2026-10-01' } as PlannerBlock;

describe('planBlockSave', () => {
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
