import { describe, expect, it } from 'vitest';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import { findPlannerConflicts } from '@/lib/planner/conflicts';
import { findNextFreeSlot } from '@/lib/planner/free-slots';
import { planPlannerAutoResolve } from '@/lib/planner/auto-resolve';
import { segmentForDate } from '@/lib/planner/segments';
import { layoutPlannerDay } from '@/lib/planner/overlap';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerBlockException } from '@/types/planner';

const habit: Habit = { id: 'h', user_id: 'u', category_id: null, name: 'Read', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] }, is_active: true, carry_over: false, created_at: '2026-08-24T00:00:00Z', updated_at: '' };
const block: PlannerBlock = { id: 'b', user_id: 'u', source_type: 'habit', task_id: null, habit_id: 'h', start_date: '2026-08-24', start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_one_off: false, is_all_day: false, created_at: '', updated_at: '' };
const exception: PlannerBlockException = { id: 'x', user_id: 'u', block_id: 'b', original_date: '2026-08-25', moved_date: '2026-08-27', start_time: null, duration_minutes: null, is_skipped: true, keep_in_place: false, created_at: '', updated_at: '' };
const expand = (b: PlannerBlock, h = habit, blockExceptions: PlannerBlockException[] = [], breakDays?: Set<string>) => buildPlannerOccurrences({ calendars: [], events: [], eventExceptions: [], blocks: [b], blockExceptions, tasks: [], habits: [h], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC', breakDays });

describe('habit block modes', () => {
  it.each(['2026-08-24', '2026-08-25', '2026-08-27'])('one-off occurs only on its current start date %s, ignoring exceptions', (start_date) => {
    expect(expand({ ...block, start_date, is_one_off: true }, habit, [exception]).map((item) => item.dateKey)).toEqual([start_date]);
  });
  it('one-off ignores quota weekdays', () => {
    expect(expand({ ...block, start_date: '2026-08-25', is_one_off: true, quota_weekdays: [1, 3] }, { ...habit, schedule_type: 'times_per_week', schedule_config: { times: 2 } }).map((item) => item.dateKey)).toEqual(['2026-08-25']);
  });
  it.each(['habit', 'task'] as const)('all-day %s has no timed segment or lane', (source_type) => {
    const items = expand({ ...block, source_type, habit_id: source_type === 'habit' ? 'h' : null, task_id: source_type === 'task' ? 't' : null, is_one_off: source_type === 'habit', is_all_day: true, start_time: '00:00', duration_minutes: 1440 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ isAllDay: true, startTime: null, durationMinutes: null, endDateKey: '2026-08-24' });
    expect(segmentForDate(items[0], '2026-08-24')).toBeNull();
    expect(layoutPlannerDay(items, '2026-08-24', { hourHeight: 60, minBlockPx: 20 }).size).toBe(0);
    const event = { ...items[0], kind: 'event' as const, isAllDay: false, startTime: '09:00', durationMinutes: 60, sourceId: 'e', occurrenceKey: 'event:e' };
    expect(findPlannerConflicts([...items, event]).size).toBe(0);
    expect(planPlannerAutoResolve({ occurrences: [...items, event], pinnedKeys: new Set(), rangeStart: '2026-08-24', rangeEnd: '2026-08-24', now: new Date('2026-08-24T08:00:00Z'), timeZone: 'UTC', workingHours: { start: '09:00', end: '10:00' } })).toEqual({ moves: [], stuck: [] });
  });
  it('keeps break-day habits visible but never busy, conflicting or auto-moved', () => {
    const [item] = expand({ ...block, is_one_off: true }, habit, [], new Set(['2026-08-24']));
    expect(item).toMatchObject({ isBreakDay: true });
    const event = { ...item, kind: 'event' as const, isBreakDay: false, sourceId: 'e', occurrenceKey: 'event:e' };
    expect(findPlannerConflicts([item, event]).size).toBe(0);
    const query = { dateKey: '2026-08-24', durationMinutes: 60, items: [item], workingHours: { start: '09:00', end: '10:00' }, now: new Date('2026-08-24T08:00:00Z'), timeZone: 'UTC' };
    expect(findNextFreeSlot(query)?.startTime).toBe('09:00');
    expect(planPlannerAutoResolve({ ...query, occurrences: [item, event], pinnedKeys: new Set(), rangeStart: query.dateKey, rangeEnd: query.dateKey })).toEqual({ moves: [], stuck: [] });
  });
  it('hides pre-creation and archived habits, including moved occurrences', () => {
    expect(expand({ ...block, is_one_off: true }, { ...habit, created_at: '2026-08-25T00:00:00Z' })).toEqual([]);
    expect(expand(block, { ...habit, is_active: false })).toEqual([]);
    expect(expand(block, habit, [{ ...exception, original_date: '2026-08-26', is_skipped: false, moved_date: '2026-08-23' }]).some((item) => item.dateKey < '2026-08-24')).toBe(false);
  });
});
