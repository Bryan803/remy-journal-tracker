import { describe, expect, it } from 'vitest';
import { applyDayTaskStateAsOf } from '@/lib/day-tasks/state';
import { getDayTaskCompletionDate, isDayTaskComplete } from '@/lib/daily-progress';
import type { DayTask, DayTaskState } from '@/types/database';

const task: DayTask = { id: 'task', user_id: 'user', name: 'Read', task_date: '2026-08-01', type: 'track', target_value: 10, target_unit: 'pages', current_value: 9, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
const state = (overrides: Partial<DayTaskState>): DayTaskState => ({ id: 'state', task_id: 'task', user_id: 'user', state_date: '2026-08-01', current_value: 2, completed_time: null, submitted_at: '2026-08-01T12:00:00Z', completed_at: null, created_at: '', updated_at: '', ...overrides });

describe('date-specific day task state', () => {
  it('uses the latest snapshot on or before the selected date without leaking a later edit backward', () => {
    const states = [state({}), state({ id: 'later', state_date: '2026-08-03', current_value: 10, completed_at: '2026-08-25T00:00:00Z' })];
    expect(applyDayTaskStateAsOf(task, states, '2026-08-02').current_value).toBe(2);
    const completed = applyDayTaskStateAsOf(task, states, '2026-08-03');
    expect(completed.current_value).toBe(10);
    expect(getDayTaskCompletionDate(completed, 'Asia/Jakarta')).toBe('2026-08-03');
  });

  it('derives tracking completion from the current target instead of a stale timestamp', () => {
    const adjustedTask = { ...task, current_value: 2, target_value: 3, completed_at: '2026-08-03T02:00:00.000Z', state_date: '2026-08-03' };
    expect(isDayTaskComplete(adjustedTask)).toBe(false);
    expect(getDayTaskCompletionDate(adjustedTask, 'Asia/Jakarta')).toBeUndefined();

    const completed = { ...adjustedTask, target_value: 2, completed_at: null };
    expect(isDayTaskComplete(completed)).toBe(true);
    expect(getDayTaskCompletionDate(completed, 'Asia/Jakarta')).toBe('2026-08-03');
  });
});
