import { describe, expect, it } from 'vitest';
import { plannerBlockDoneCheck } from '@/lib/planner/block-status';
import type { PlannerBlock, PlannerOccurrence, PlannerWeekData } from '@/types/planner';

function block(id: string, sourceType: 'task' | 'habit'): PlannerBlock {
  return {
    id, user_id: 'user', source_type: sourceType, task_id: sourceType === 'task' ? `task-${id}` : null, habit_id: sourceType === 'habit' ? 'habit' : null,
    start_date: '2026-08-24', start_time: '09:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '',
  };
}

function occurrence(blockId: string, kind: PlannerOccurrence['kind'], dateKey: string): PlannerOccurrence {
  return {
    id: `${blockId}:${dateKey}`, occurrenceKey: `${kind}:${blockId}:${dateKey}`, kind, sourceId: blockId, title: blockId, dateKey, endDateKey: dateKey,
    isAllDay: false, startTime: '09:00', durationMinutes: 30, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

const status = (done: boolean) => ({ done }) as NonNullable<PlannerWeekData['blockTaskStatus']>[string];
const completion = (done: boolean) => ({ done }) as NonNullable<PlannerWeekData['habitCompletions']>[string];

describe('plannerBlockDoneCheck', () => {
  it('task blocks follow the day task status as of today; habit blocks the completion on the date they land on', () => {
    const isDone = plannerBlockDoneCheck({
      blocks: [block('t-done', 'task'), block('t-open', 'task'), block('h', 'habit')],
      blockTaskStatus: { 'task-t-done': status(true), 'task-t-open': status(false) },
      habitCompletions: { 'habit:2026-08-25': completion(true), 'habit:2026-08-26': completion(false) },
    });
    expect(isDone(occurrence('t-done', 'task', '2026-08-27'))).toBe(true);
    expect(isDone(occurrence('t-open', 'task', '2026-08-27'))).toBe(false);
    expect(isDone(occurrence('h', 'habit', '2026-08-25'))).toBe(true);
    expect(isDone(occurrence('h', 'habit', '2026-08-26'))).toBe(false);
    expect(isDone(occurrence('h', 'habit', '2026-08-27'))).toBe(false);
  });

  it('is never done for unknown blocks, events, or when the status reads are absent', () => {
    const isDone = plannerBlockDoneCheck({ blocks: [block('t', 'task'), block('h', 'habit')] });
    expect(isDone(occurrence('t', 'task', '2026-08-25'))).toBe(false);
    expect(isDone(occurrence('h', 'habit', '2026-08-25'))).toBe(false);
    expect(isDone(occurrence('missing', 'task', '2026-08-25'))).toBe(false);
    expect(isDone({ ...occurrence('t', 'event', '2026-08-25') })).toBe(false);
  });
});
