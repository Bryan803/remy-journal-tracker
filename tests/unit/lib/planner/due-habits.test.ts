import { describe, expect, it } from 'vitest';
import { selectPlannerHabitTray } from '@/lib/planner/due-habits';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerBlockException } from '@/types/planner';

const habit = (id: string, name: string, extra: Partial<Habit> = {}): Habit => ({
  id, user_id: 'user', category_id: null, name, description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...extra,
});

const habitBlock = (id: string, habitId: string, startDate = '2026-08-24'): PlannerBlock => ({
  id, user_id: 'user', source_type: 'habit', task_id: null, habit_id: habitId,
  start_date: startDate, start_time: '08:00', duration_minutes: 30, reminder_offsets: [],
  quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '',
});

const range = { rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC' } as const;
const selectedDateKey = '2026-08-24'; // Monday
const weekday = new Date(`${selectedDateKey}T00:00:00.000Z`).getUTCDay();

function occurrencesFor(habits: Habit[], blocks: PlannerBlock[], blockExceptions: PlannerBlockException[] = []) {
  return buildPlannerOccurrences({ calendars: [], events: [], eventExceptions: [], blocks, blockExceptions, tasks: [], habits, notes: [], ...range });
}

describe('selectPlannerHabitTray', () => {
  it('keeps a planned habit marked on the selected date', () => {
    const clockIn = habit('h1', 'Clock-In Kerja');
    const habits = [clockIn];
    const blocks = [habitBlock('b1', 'h1')];
    const occurrences = occurrencesFor(habits, blocks);
    const result = selectPlannerHabitTray({ habits, dueHabits: [clockIn], blocks, occurrences, selectedDateKey, weekday });
    expect(result).toEqual([expect.objectContaining({ id: 'h1', isDue: true, isPlanned: true, isPlannedOnDate: true })]);
  });

  it('keeps a habit due when its block occurrence on that date is skipped', () => {
    const clockIn = habit('h1', 'Clock-In Kerja');
    const habits = [clockIn];
    const blocks = [habitBlock('b1', 'h1')];
    const blockExceptions: PlannerBlockException[] = [
      { id: 'x1', user_id: 'user', block_id: 'b1', original_date: selectedDateKey, is_skipped: true, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: false, created_at: '', updated_at: '' },
    ];
    const occurrences = occurrencesFor(habits, blocks, blockExceptions);
    const result = selectPlannerHabitTray({ habits, dueHabits: [clockIn], blocks, occurrences, selectedDateKey, weekday });
    expect(result.map((h) => h.id)).toEqual(['h1']);
  });

  it('deduplicates a habit that appears twice in dueHabits (e.g. times-per-week)', () => {
    const swim = habit('h2', 'Swim', { schedule_type: 'times_per_week', schedule_config: { times: 2 } });
    const result = selectPlannerHabitTray({ habits: [swim], dueHabits: [swim, swim], blocks: [], occurrences: [], selectedDateKey, weekday });
    expect(result.map((h) => h.id)).toEqual(['h2']);
  });

  it('keeps a habit due when it is only planned on another day', () => {
    const clockIn = habit('h1', 'Clock-In Kerja');
    const habits = [clockIn];
    // Block starts on Tuesday; on the focused Monday it does not occur.
    const blocks = [habitBlock('b1', 'h1', '2026-08-25')];
    const occurrences = occurrencesFor(habits, blocks);
    const result = selectPlannerHabitTray({ habits, dueHabits: [clockIn], blocks, occurrences, selectedDateKey, weekday });
    expect(result.map((h) => h.id)).toEqual(['h1']);
  });
});


describe('planner habit tray', () => {
  it('lists due habits first, followed by other active habits, deduplicated', () => {
    const other = habit('other', 'Other');
    const due = habit('due', 'Due');
    const hidden = habit('hidden', 'Archived', { is_active: false });
    const future = habit('future', 'Future', { created_at: '2026-08-25T00:00:00Z' });
    const rows = selectPlannerHabitTray({ habits: [other, hidden, future, due], dueHabits: [due, due], blocks: [], occurrences: [], selectedDateKey });
    expect(rows.map((row) => [row.id, row.isDue, row.isPlanned])).toEqual([['due', true, false], ['other', false, false]]);
  });
  it('marks weekly repeat plans for the week, while one-offs mark their date only', () => {
    const h = habit('h', 'Swim', { schedule_type: 'times_per_week', schedule_config: { times: 2 } });
    const oneOff = { ...habitBlock('once', 'h', '2026-08-25'), is_one_off: true };
    const repeat = { ...habitBlock('repeat', 'h'), quota_weekdays: [3] };
    const tray = (blocks: PlannerBlock[], date = selectedDateKey) => selectPlannerHabitTray({ habits: [h], dueHabits: [], blocks, occurrences: occurrencesFor([h], blocks), selectedDateKey: date })[0];
    expect(tray([oneOff])).toMatchObject({ isPlanned: false, isPlannedOnDate: false, isPlannedThisWeek: false });
    expect(tray([oneOff], '2026-08-25')).toMatchObject({ isPlanned: true, isPlannedOnDate: true, isPlannedThisWeek: false });
    expect(tray([repeat])).toMatchObject({ isPlanned: true, isPlannedOnDate: false, isPlannedThisWeek: true });
  });
});
