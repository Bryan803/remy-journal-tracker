import { describe, expect, it } from 'vitest';
import { habitBlockLateness } from '@/lib/planner/block-lateness';
import { daysLate } from '@/lib/lateness';
import { addCalendarDays } from '@/lib/calendar-date';
import type { PlannerBlock, PlannerBlockException } from '@/types/planner';
import type { Habit, HabitCompletion } from '@/types/database';
import {
  buildNudgeCandidates,
  type NudgeHabit,
  type NudgeHabitCompletion,
} from '../../../../supabase/functions/_shared/nudge-sources';

// 2026-08-26 is a Wednesday.
const TODAY = '2026-08-26';
const TZ = 'UTC';

const habit = (id: string, overrides: Partial<Habit> = {}): Habit => ({
  id, user_id: 'user', category_id: null, name: `Habit ${id}`, description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T12:00:00Z', updated_at: '', ...overrides,
});
const block = (id: string, habitId: string, overrides: Partial<PlannerBlock> = {}): PlannerBlock => ({
  id, user_id: 'user', source_type: 'habit', task_id: null, habit_id: habitId, start_date: '2026-08-01',
  start_time: '09:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false,
  created_at: '', updated_at: '', ...overrides,
});
const exception = (blockId: string, originalDate: string, overrides: Partial<PlannerBlockException> = {}): PlannerBlockException => ({
  id: `${blockId}:${originalDate}`, user_id: 'user', block_id: blockId, original_date: originalDate, is_skipped: false,
  moved_date: null, start_time: null, duration_minutes: null, keep_in_place: false, created_at: '', updated_at: '', ...overrides,
});
const done = (habitId: string, date: string): HabitCompletion => ({
  id: `${habitId}:${date}`, habit_id: habitId, completed_date: date, completed: true, value: null,
  input_text: null, input_image_url: null, completed_late: false, created_at: '',
});
const doneRange = (habitId: string, start: string, end: string) => {
  const rows: HabitCompletion[] = [];
  for (let date = start; date <= end; date = addCalendarDays(date, 1)) rows.push(done(habitId, date));
  return rows;
};

interface Case {
  name: string;
  habits: Habit[];
  blocks: PlannerBlock[];
  exceptions?: PlannerBlockException[];
  completions: HabitCompletion[];
  expected: Record<string, number>;
  breakDays?: Set<string>;
}

const span = (start: string, end: string) => { const out = new Set<string>(); for (let d = start; d <= end; d = addCalendarDays(d, 1)) out.add(d); return out; };

const cases: Case[] = [
  { name: 'daily block missed 3 days', habits: [habit('d')], blocks: [block('b', 'd')], completions: doneRange('d', '2026-08-01', '2026-08-22'), expected: { d: 3 } },
  { name: 'daily block on time', habits: [habit('d')], blocks: [block('b', 'd')], completions: doneRange('d', '2026-08-01', '2026-08-25'), expected: { d: 0 } },
  {
    name: 'quota block on Mon/Wed/Fri, Monday missed',
    habits: [habit('q', { schedule_type: 'times_per_week', schedule_config: { times: 2 } })],
    blocks: [block('b', 'q', { quota_weekdays: [1, 3, 5] })],
    completions: [done('q', '2026-08-03'), done('q', '2026-08-05'), done('q', '2026-08-10'), done('q', '2026-08-12'), done('q', '2026-08-17'), done('q', '2026-08-23')],
    expected: { q: 2 },
  },
  {
    name: 'quota block credited by an off-day entry',
    habits: [habit('q', { schedule_type: 'times_per_week', schedule_config: { times: 2 } })],
    blocks: [block('b', 'q', { quota_weekdays: [1, 3, 5] })],
    completions: [done('q', '2026-08-03'), done('q', '2026-08-05'), done('q', '2026-08-10'), done('q', '2026-08-12'), done('q', '2026-08-17'), done('q', '2026-08-19'), done('q', '2026-08-25')],
    expected: { q: 0 },
  },
  {
    name: 'skipped day is not a miss',
    habits: [habit('d')], blocks: [block('b', 'd')], exceptions: [exception('b', '2026-08-24', { is_skipped: true })],
    completions: doneRange('d', '2026-08-01', '2026-08-23'), expected: { d: 1 },
  },
  {
    name: 'a pin-only day and a same-day auto-move are normal occurrences (done = on time)',
    habits: [habit('d')], blocks: [block('b', 'd')],
    exceptions: [exception('b', '2026-08-24', { keep_in_place: true }), exception('b', '2026-08-25', { start_time: '13:00' })],
    completions: doneRange('d', '2026-08-01', '2026-08-25'), expected: { d: 0 },
  },
  {
    name: 'a pin-only day still counts as missed when not done',
    habits: [habit('d')], blocks: [block('b', 'd')], exceptions: [exception('b', '2026-08-24', { keep_in_place: true })],
    completions: doneRange('d', '2026-08-01', '2026-08-23'), expected: { d: 2 },
  },
  {
    name: 'moved day is judged on its new date',
    habits: [habit('m', { schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-07-01T00:00:00Z' })],
    blocks: [block('b', 'm', { start_date: '2026-07-01' })],
    exceptions: [exception('b', '2026-08-17', { moved_date: '2026-08-19' })],
    // Done on the original Monday but not on the moved-to Wednesday, then missed Monday 2026-08-24.
    completions: [done('m', '2026-08-10'), done('m', '2026-08-17')], expected: { m: 7 },
  },
  {
    name: 'moved day done on its new date',
    habits: [habit('m', { schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-07-01T00:00:00Z' })],
    blocks: [block('b', 'm', { start_date: '2026-07-01' })],
    exceptions: [exception('b', '2026-08-17', { moved_date: '2026-08-19' })],
    completions: [done('m', '2026-08-10'), done('m', '2026-08-19')], expected: { m: 2 },
  },
  {
    name: 'block start_date after the habit was created',
    habits: [habit('s', { created_at: '2026-07-01T00:00:00Z' })], blocks: [block('b', 's', { start_date: '2026-08-20' })],
    completions: [], expected: { s: 6 },
  },
  {
    name: 'two blocks for one habit use the earliest run',
    habits: [habit('s', { created_at: '2026-07-01T00:00:00Z' })],
    blocks: [block('b1', 's', { start_date: '2026-08-20' }), block('b2', 's', { start_date: '2026-08-23' })],
    completions: [], expected: { s: 6 },
  },
  {
    name: 'old miss caps at the 60-day lookback',
    habits: [habit('c', { schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-03-01T00:00:00Z' })],
    blocks: [block('b', 'c', { start_date: '2026-03-01' })], completions: [], expected: { c: 60 },
  },
  {
    name: 'break inside a miss run',
    // Missed 21, break 22–23, missed 24–25: late since 21, 5 days minus 2 break days.
    habits: [habit('d')], blocks: [block('b', 'd')], completions: doneRange('d', '2026-08-01', '2026-08-20'),
    breakDays: span('2026-08-22', '2026-08-23'), expected: { d: 3 },
  },
  {
    name: 'break at the start of a miss run',
    // Break 21–23, missed 24–25: late since 24 → 2.
    habits: [habit('d')], blocks: [block('b', 'd')], completions: doneRange('d', '2026-08-01', '2026-08-20'),
    breakDays: span('2026-08-21', '2026-08-23'), expected: { d: 2 },
  },
  {
    name: 'full-break week for a quota block',
    // 2×/week on Mon/Wed/Fri; week 17–23 is all break and empty (skipped, not missed), Mon 24 missed → late since 24 → 2.
    habits: [habit('q', { schedule_type: 'times_per_week', schedule_config: { times: 2 } })],
    blocks: [block('b', 'q', { quota_weekdays: [1, 3, 5] })],
    completions: [done('q', '2026-08-03'), done('q', '2026-08-05'), done('q', '2026-08-10'), done('q', '2026-08-12')],
    breakDays: span('2026-08-17', '2026-08-23'), expected: { q: 2 },
  },
  {
    name: 'done on a break day ends the run',
    // Missed 21, break 22–24 with an entry on 23, missed 25 → late since 25 → 1.
    habits: [habit('d')], blocks: [block('b', 'd')], completions: [...doneRange('d', '2026-08-01', '2026-08-20'), done('d', '2026-08-23')],
    breakDays: span('2026-08-22', '2026-08-24'), expected: { d: 1 },
  },
  {
    name: 'quota block done on a break day ends the run',
    // 1×/week on Fridays: Fri 21 missed (week 17–23 empty), Mon 24 is a break day with an entry → not late.
    habits: [habit('q', { schedule_type: 'times_per_week', schedule_config: { times: 1 } })],
    blocks: [block('b', 'q', { quota_weekdays: [5] })],
    completions: [done('q', '2026-08-07'), done('q', '2026-08-14'), done('q', '2026-08-24')],
    breakDays: span('2026-08-24', '2026-08-24'), expected: { q: 0 },
  },
];

const edgeCompletion = (row: HabitCompletion): NudgeHabitCompletion => ({
  habit_id: row.habit_id, completed_date: row.completed_date, completed: row.completed, value: row.value,
  completed_time: row.completed_time ?? null, tracker_response: row.tracker_response ?? null,
  input_text: row.input_text, input_image_url: row.input_image_url,
});

describe('Planner habit-block lateness matches push nudges', () => {
  it.each(cases)('$name', ({ habits, blocks, exceptions = [], completions, expected, breakDays }) => {
    const edge = buildNudgeCandidates({
      blocks, blockExceptions: exceptions,
      habits: new Map(habits.map((item) => [item.id, item as unknown as NudgeHabit])),
      tasks: [], taskStates: [], habitCompletions: completions.map(edgeCompletion), historyLoaded: true, todayKey: TODAY, timeZone: TZ,
      breakDays,
    });
    const app = habitBlockLateness({ blocks, blockExceptions: exceptions, habits, completions, todayKey: TODAY, timeZone: TZ, breakDays });
    for (const item of habits) {
      const edgeSince = edge.find((candidate) => candidate.itemKey === `habit:${item.id}`)?.lateSinceDateKey ?? null;
      const edgeDays = edgeSince ? daysLate(edgeSince, TODAY, breakDays) : 0;
      expect(edgeDays).toBe(expected[item.id]);
      for (const row of blocks.filter((entry) => entry.habit_id === item.id)) {
        const appSince = app[row.id]?.lateSince;
        expect(appSince ? daysLate(appSince, TODAY, breakDays) : 0).toBe(edgeDays);
      }
    }
  });

  it('gives each block its own run start so done occurrences stay unbadged', () => {
    const habits = [habit('s', { created_at: '2026-07-01T00:00:00Z' })];
    const blocks = [block('b1', 's', { start_date: '2026-08-20' }), block('b2', 's', { start_date: '2026-08-23' })];
    const app = habitBlockLateness({ blocks, blockExceptions: [], habits, completions: [], todayKey: TODAY, timeZone: TZ });
    expect(app.b1).toEqual({ runStart: '2026-08-20', lateSince: '2026-08-20' });
    expect(app.b2).toEqual({ runStart: '2026-08-23', lateSince: '2026-08-20' });
  });

  it('ignores task blocks, disabled blocks and blocks without a loaded habit', () => {
    const app = habitBlockLateness({
      blocks: [block('t', 'x', { source_type: 'task', habit_id: null, task_id: 'task' }), block('off', 'd', { is_enabled: false }), block('gone', 'missing')],
      blockExceptions: [], habits: [habit('d')], completions: [], todayKey: TODAY, timeZone: TZ,
    });
    expect(app).toEqual({});
  });
});

describe('habitBlockLateness with break days', () => {
  const span = (start: string, end: string) => { const out = new Set<string>(); for (let d = start; d <= end; d = addCalendarDays(d, 1)) out.add(d); return out; };

  it('block lateness skips break days', () => {
    const input = { habits: [habit('d')], blocks: [block('b', 'd')], blockExceptions: [], completions: doneRange('d', '2026-08-01', '2026-08-20'), todayKey: TODAY, timeZone: TZ };
    expect(habitBlockLateness(input).b?.lateSince).toBe('2026-08-21');
    expect(habitBlockLateness({ ...input, breakDays: span('2026-08-21', '2026-08-25') })).toEqual({});
    expect(habitBlockLateness({ ...input, breakDays: span('2026-08-21', '2026-08-23') }).b).toEqual({ runStart: '2026-08-24', lateSince: '2026-08-24' });
  });

  it('one-off habits never become late, including on due days', () => {
    const input = { habits: [habit('h')], blocks: [block('once', 'h', { is_one_off: true })], blockExceptions: [], completions: [], todayKey: TODAY, timeZone: TZ };
    expect(habitBlockLateness(input)).toEqual({});
    expect(buildNudgeCandidates({ ...input, habits: new Map(input.habits.map(h => [h.id, h as NudgeHabit])), tasks: [], taskStates: [], habitCompletions: [], historyLoaded: true })).toEqual([]);
  });

  it('a done off-day ends the repeating block miss run', () => {
    const input = { habits: [habit('h', { schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } })], blocks: [block('b', 'h')], blockExceptions: [], todayKey: TODAY, timeZone: TZ };
    expect(habitBlockLateness({ ...input, completions: [] }).b).toBeDefined();
    expect(habitBlockLateness({ ...input, completions: [done('h', '2026-08-25')] })).toEqual({});
    expect(buildNudgeCandidates({ ...input, habits: new Map(input.habits.map(h => [h.id, h as NudgeHabit])), tasks: [], taskStates: [], habitCompletions: [edgeCompletion(done('h', '2026-08-25'))], historyLoaded: true })).toEqual([]);
  });

  it('all-day repeating habits retain the same lateness as timed blocks', () => {
    const input = { habits: [habit('h')], blockExceptions: [], completions: [], todayKey: TODAY, timeZone: TZ };
    const timed = habitBlockLateness({ ...input, blocks: [block('b', 'h')] });
    expect(timed.b).toBeDefined();
    expect(habitBlockLateness({ ...input, blocks: [block('b', 'h', { is_all_day: true, start_time: '00:00', duration_minutes: 1440 })] })).toEqual(timed);
  });
});
