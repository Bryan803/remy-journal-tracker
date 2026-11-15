import { describe, expect, it } from 'vitest';
import {
  buildNudgeCandidates,
  expandBlockOccurrencesWithDone,
  isHabitEntryDone,
  isTaskStateDone,
  latestTaskState,
  NUDGE_LOOKBACK_DAYS,
  type NudgeHabit,
  type NudgeHabitCompletion,
  type NudgeSourceInput,
  type NudgeTaskState,
} from '../../../../supabase/functions/_shared/nudge-sources';
import { collectDueNudges, collectDuePlannerReminders, formatStartingLateBody, mergeAtStartNudges, type EdgeBlock } from '../../../../supabase/functions/_shared/reminders';

// 2026-03-10 is a Tuesday. Lookback start = 2026-01-09.
const TODAY = '2026-03-10';

const habit = (overrides: Partial<NudgeHabit> = {}): NudgeHabit => ({
  id: 'h1', name: 'Stretch', type: 'yes_no', tracker_mode: 'choice', target_value: null,
  schedule_type: 'daily', schedule_config: {}, created_at: '2025-01-01T00:00:00Z', ...overrides,
});
const block = (overrides: Partial<EdgeBlock> = {}): EdgeBlock => ({
  id: 'b1', source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2025-12-01',
  start_time: '09:00:00', reminder_offsets: [10], quota_weekdays: [], ...overrides,
});
const taskBlock = (overrides: Partial<EdgeBlock> = {}): EdgeBlock =>
  block({ id: 'tb1', source_type: 'task', task_id: 't1', habit_id: null, start_date: '2026-03-07', ...overrides });
const done = (completed_date: string, overrides: Partial<NudgeHabitCompletion> = {}): NudgeHabitCompletion => ({
  habit_id: 'h1', completed_date, completed: true, value: null, completed_time: null,
  tracker_response: null, input_text: null, input_image_url: null, ...overrides,
});
const taskState = (state_date: string, overrides: Partial<NudgeTaskState> = {}): NudgeTaskState => ({
  task_id: 't1', state_date, current_value: null, completed_time: null, completed_at: null,
  updated_at: `${state_date}T12:00:00Z`, ...overrides,
});
const input = (overrides: Partial<NudgeSourceInput> = {}): NudgeSourceInput => ({
  blocks: [block()], blockExceptions: [], habits: new Map([['h1', habit()]]),
  tasks: [{ id: 't1', name: 'Write report', type: 'yes_no', target_value: null }],
  taskStates: [], habitCompletions: [], historyLoaded: true, todayKey: TODAY, timeZone: 'UTC', ...overrides,
});
const nudgesAt = (candidates: ReturnType<typeof buildNudgeCandidates>, prevIso: string, nowIso: string) =>
  collectDueNudges(candidates, 'UTC', new Date(prevIso), new Date(nowIso));

describe('buildNudgeCandidates — habit blocks', () => {
  it('daily habit missed 5 days → candidate lateSince = first missed day, daysLate 5', () => {
    const candidates = buildNudgeCandidates(input({ habitCompletions: [done('2026-03-03'), done('2026-03-04')] }));
    expect(candidates).toEqual([{ itemKey: 'habit:h1', title: 'Stretch', startTime: '09:00:00', lateSinceDateKey: '2026-03-05' }]);
    const due = nudgesAt(candidates, '2026-03-10T08:55:00Z', '2026-03-10T09:00:00Z');
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ occurrenceKey: 'nudge:habit:h1:2026-03-10', daysLate: 5 });
  });

  it('exactly one nudge per local day', () => {
    const candidates = buildNudgeCandidates(input({ habitCompletions: [done('2026-03-04')] }));
    let total = 0;
    const start = Date.parse('2026-03-10T00:00:00Z');
    for (let t = start; t < start + 86_400_000; t += 5 * 60_000) {
      total += nudgesAt(candidates, new Date(t).toISOString(), new Date(t + 5 * 60_000).toISOString()).length;
    }
    expect(total).toBe(1);
  });

  it('habit done today → no candidate', () => {
    expect(buildNudgeCandidates(input({ habitCompletions: [done(TODAY)] }))).toEqual([]);
  });

  it('habit done yesterday, missed today → no candidate (today not late)', () => {
    expect(buildNudgeCandidates(input({ habitCompletions: [done('2026-03-09')] }))).toEqual([]);
  });

  it('judges entries with the habit-type rules (count below target is not done)', () => {
    const habits = new Map([['h1', habit({ type: 'count', target_value: 3 })]]);
    const candidates = buildNudgeCandidates(input({ habits, habitCompletions: [done('2026-03-08', { value: 3 }), done('2026-03-09', { value: 1 })] }));
    expect(candidates[0]?.lateSinceDateKey).toBe('2026-03-09');
  });

  it('skipped block occurrence is not counted as missed', () => {
    const candidates = buildNudgeCandidates(input({
      habitCompletions: [done('2026-03-06')],
      blockExceptions: [{ block_id: 'b1', original_date: '2026-03-07', is_skipped: true, moved_date: null, start_time: null }],
    }));
    expect(candidates[0]?.lateSinceDateKey).toBe('2026-03-08');
  });

  it('moved occurrence is judged on its moved date', () => {
    // Tuesdays only: 2026-03-03 occurrence moved to Thursday 2026-03-05.
    const habits = new Map([['h1', habit({ schedule_type: 'specific_days', schedule_config: { days: [2] } })]]);
    const blockExceptions = [{ block_id: 'b1', original_date: '2026-03-03', is_skipped: false, moved_date: '2026-03-05', start_time: null }];
    expect(buildNudgeCandidates(input({ habits, blockExceptions, habitCompletions: [done('2026-02-24'), done('2026-03-05')] }))).toEqual([]);
    expect(buildNudgeCandidates(input({ habits, blockExceptions, habitCompletions: [done('2026-02-24'), done('2026-03-03')] }))[0]?.lateSinceDateKey).toBe('2026-03-05');
  });

  it('habit created yesterday with no completions → daysLate <= 1 (first-day clamp)', () => {
    const habits = new Map([['h1', habit({ created_at: '2026-03-09T00:00:00Z' })]]);
    const candidates = buildNudgeCandidates(input({ habits }));
    expect(candidates[0]?.lateSinceDateKey).toBe('2026-03-09');
    expect(nudgesAt(candidates, '2026-03-10T08:55:00Z', '2026-03-10T09:00:00Z')[0]?.daysLate).toBe(1);
  });

  it('times_per_week quota block is clamped to the habit first day', () => {
    const habits = new Map([['h1', habit({ schedule_type: 'times_per_week', created_at: '2026-03-08T00:00:00Z' })]]);
    const blocks = [block({ quota_weekdays: [0, 1, 2, 3, 4, 5, 6] })];
    expect(buildNudgeCandidates(input({ habits, blocks }))[0]?.lateSinceDateKey).toBe('2026-03-08');
  });

  it('first-day clamp uses the profile time zone', () => {
    // 2026-03-08T20:00Z is already 03-09 in Jakarta.
    const habits = new Map([['h1', habit({ created_at: '2026-03-08T20:00:00Z' })]]);
    expect(buildNudgeCandidates(input({ habits, timeZone: 'Asia/Jakarta' }))[0]?.lateSinceDateKey).toBe('2026-03-09');
  });

  it('block with empty reminder_offsets still yields a nudge candidate', () => {
    expect(buildNudgeCandidates(input({ blocks: [block({ reminder_offsets: [] })] }))[0]?.lateSinceDateKey).toBe('2026-01-09');
  });

  it('undone for longer than the lookback → daysLate 60, still nudged', () => {
    const candidates = buildNudgeCandidates(input());
    expect(candidates[0]?.lateSinceDateKey).toBe('2026-01-09');
    expect(NUDGE_LOOKBACK_DAYS).toBe(60);
    expect(nudgesAt(candidates, '2026-03-10T08:55:00Z', '2026-03-10T09:00:00Z')[0]?.daysLate).toBe(60);
  });

  it('private or inactive habit (absent from the habits map) yields nothing', () => {
    expect(buildNudgeCandidates(input({ habits: new Map() }))).toEqual([]);
  });

  it('block starting after today yields nothing', () => {
    expect(buildNudgeCandidates(input({ blocks: [block({ start_date: '2026-03-11' })] }))).toEqual([]);
  });
});

describe('buildNudgeCandidates — task blocks', () => {
  it('task block undone, block date 3 days ago → lateSince = block date', () => {
    const candidates = buildNudgeCandidates(input({ blocks: [taskBlock()], taskStates: [taskState('2026-03-07')] }));
    expect(candidates).toEqual([{ itemKey: 'task:t1', title: 'Write report', startTime: '09:00:00', lateSinceDateKey: '2026-03-07' }]);
    expect(nudgesAt(candidates, '2026-03-10T08:55:00Z', '2026-03-10T09:00:00Z')[0]?.daysLate).toBe(3);
  });

  it('task block whose task was finished later (state after block date) → no candidate', () => {
    const taskStates = [taskState('2026-03-07'), taskState('2026-03-09', { completed_at: '2026-03-09T10:00:00Z' })];
    expect(buildNudgeCandidates(input({ blocks: [taskBlock()], taskStates }))).toEqual([]);
  });

  it('task re-opened after completion is late again', () => {
    const taskStates = [taskState('2026-03-08', { completed_at: '2026-03-08T10:00:00Z' }), taskState('2026-03-09')];
    expect(buildNudgeCandidates(input({ blocks: [taskBlock()], taskStates }))[0]?.lateSinceDateKey).toBe('2026-03-07');
  });

  it('task block today is not late yet', () => {
    expect(buildNudgeCandidates(input({ blocks: [taskBlock({ start_date: TODAY })] }))).toEqual([]);
  });

  it('moved task occurrence is judged on its moved date', () => {
    const blockExceptions = [{ block_id: 'tb1', original_date: '2026-03-05', is_skipped: false, moved_date: '2026-03-08', start_time: null }];
    expect(buildNudgeCandidates(input({ blocks: [taskBlock({ start_date: '2026-03-05' })], blockExceptions }))[0]?.lateSinceDateKey).toBe('2026-03-08');
  });

  it('skipped task occurrence yields nothing', () => {
    const blockExceptions = [{ block_id: 'tb1', original_date: '2026-03-07', is_skipped: true, moved_date: null, start_time: null }];
    expect(buildNudgeCandidates(input({ blocks: [taskBlock()], blockExceptions }))).toEqual([]);
  });

  it('task block older than the lookback is capped at 60 days, still nudged', () => {
    expect(buildNudgeCandidates(input({ blocks: [taskBlock({ start_date: '2025-06-01' })] }))[0]?.lateSinceDateKey).toBe('2026-01-09');
  });

  it('task block whose task row is missing yields nothing', () => {
    expect(buildNudgeCandidates(input({ blocks: [taskBlock()], tasks: [] }))).toEqual([]);
  });
});

describe('expandBlockOccurrencesWithDone', () => {
  const window = (prev: string, now: string) => [new Date(prev), new Date(now)] as const;

  it("isDone marked on today's done habit occurrence → its -30 reminder is not collected", () => {
    const blocks = [block({ reminder_offsets: [-30] })];
    const doneOccurrences = expandBlockOccurrencesWithDone(input({ blocks, habitCompletions: [done(TODAY)] }), '2026-03-09', '2026-03-12');
    expect(doneOccurrences.find((o) => o.dateKey === TODAY)?.isDone).toBe(true);
    expect(collectDuePlannerReminders(doneOccurrences, 'UTC', ...window('2026-03-10T09:25:00Z', '2026-03-10T09:30:00Z'))).toEqual([]);
    const undoneOccurrences = expandBlockOccurrencesWithDone(input({ blocks }), '2026-03-09', '2026-03-12');
    expect(collectDuePlannerReminders(undoneOccurrences, 'UTC', ...window('2026-03-10T09:25:00Z', '2026-03-10T09:30:00Z'))).toHaveLength(1);
  });

  it('task occurrence isDone follows the latest state as of the occurrence date', () => {
    const blocks = [taskBlock({ start_date: TODAY, reminder_offsets: [-30] })];
    const occurrences = expandBlockOccurrencesWithDone(input({ blocks, taskStates: [taskState(TODAY, { completed_at: '2026-03-10T09:10:00Z' })] }), '2026-03-09', '2026-03-12');
    expect(occurrences).toEqual([expect.objectContaining({ occurrenceKey: `task:tb1:${TODAY}`, isDone: true, title: 'Write report' })]);
  });

  it('task finished after its block day (as of today) marks the earlier occurrence done', () => {
    const yesterday = '2026-03-09';
    const blocks = [taskBlock({ start_date: yesterday, start_time: '23:30', reminder_offsets: [-60] })];
    const occurrences = expandBlockOccurrencesWithDone(input({ blocks, taskStates: [taskState(TODAY, { completed_at: '2026-03-10T00:10:00Z' })] }), '2026-03-09', '2026-03-12');
    expect(occurrences).toEqual([expect.objectContaining({ occurrenceKey: `task:tb1:${yesterday}`, isDone: true })]);
    expect(collectDuePlannerReminders(occurrences, 'UTC', ...window('2026-03-10T00:25:00Z', '2026-03-10T00:30:00Z'))).toEqual([]);
  });

  it('keeps the reminder behaviour: blocks with empty reminder_offsets produce no occurrences', () => {
    expect(expandBlockOccurrencesWithDone(input({ blocks: [block({ reminder_offsets: [] })] }), '2026-03-09', '2026-03-12')).toEqual([]);
  });
});

describe('done predicates', () => {
  it('latestTaskState picks the latest state on/before the date, tiebreak updated_at desc', () => {
    const states = [
      taskState('2026-03-05', { updated_at: '2026-03-05T01:00:00Z' }),
      taskState('2026-03-08', { updated_at: '2026-03-08T01:00:00Z', completed_at: 'x' }),
      taskState('2026-03-08', { updated_at: '2026-03-08T05:00:00Z' }),
      taskState('2026-03-09', { completed_at: 'y' }),
      { ...taskState('2026-03-08'), task_id: 'other' },
    ];
    expect(latestTaskState('t1', states, '2026-03-08')).toBe(states[2]);
    expect(latestTaskState('t1', states, '2026-03-04')).toBeUndefined();
  });

  it('isTaskStateDone uses the task type', () => {
    expect(isTaskStateDone({ type: 'track', target_value: 3 }, taskState(TODAY, { current_value: 3 }))).toBe(true);
    expect(isTaskStateDone({ type: 'track', target_value: 3 }, taskState(TODAY, { current_value: 2, completed_at: 'x' }))).toBe(false);
    expect(isTaskStateDone({ type: 'time', target_value: null }, taskState(TODAY, { completed_time: '08:00' }))).toBe(true);
    expect(isTaskStateDone({ type: 'yes_no', target_value: null }, taskState(TODAY, { completed_at: 'x' }))).toBe(true);
    expect(isTaskStateDone({ type: 'yes_no', target_value: null }, undefined)).toBe(false);
  });

  it('isHabitEntryDone uses the habit type', () => {
    expect(isHabitEntryDone(habit(), done(TODAY))).toBe(true);
    expect(isHabitEntryDone(habit(), undefined)).toBe(false);
    expect(isHabitEntryDone(habit({ type: 'count', target_value: 5 }), done(TODAY, { value: 4 }))).toBe(false);
    expect(isHabitEntryDone(habit({ type: 'tracker', tracker_mode: 'number' }), done(TODAY, { value: 0 }))).toBe(true);
  });
});

describe('fix round 1 — weekly quota habits (I1)', () => {
  // 3×/week habit created Sunday 2026-03-01; block on Mon/Wed/Fri.
  const quota = (habitCompletions: NudgeHabitCompletion[]) => input({
    habits: new Map([['h1', habit({ schedule_type: 'times_per_week', schedule_config: { times: 3 }, created_at: '2026-03-01T00:00:00Z' })]]),
    blocks: [block({ start_date: '2026-03-01', quota_weekdays: [1, 3, 5] })],
    habitCompletions,
  });

  it('quota habit logged on off-days meets the week → no candidate', () => {
    expect(buildNudgeCandidates(quota([done('2026-03-03'), done('2026-03-05'), done('2026-03-07'), done(TODAY)]))).toEqual([]);
  });

  it('quota block Mon missed, Tue logged → Mon credited', () => {
    const lastWeekMet = [done('2026-03-02'), done('2026-03-04'), done('2026-03-06')];
    expect(buildNudgeCandidates(quota([...lastWeekMet, done(TODAY)]))).toEqual([]);
    expect(buildNudgeCandidates(quota(lastWeekMet))[0]?.lateSinceDateKey).toBe('2026-03-09');
  });

  it('quota week ended under quota → lateSince = first uncredited block date', () => {
    // One entry in the week of 03-02 credits only the first block date (rank 1); Wed (rank 2) is the first uncredited.
    expect(buildNudgeCandidates(quota([done('2026-03-03')]))[0]?.lateSinceDateKey).toBe('2026-03-04');
  });
});

describe('fix round 1 — one nudge per item (I2)', () => {
  it('habit with morning and evening blocks → one candidate, earliest time', () => {
    const blocks = [block({ id: 'b1', start_time: '19:00:00' }), block({ id: 'b2', start_time: '07:30:00' })];
    expect(buildNudgeCandidates(input({ blocks, habitCompletions: [done('2026-03-04')] }))).toEqual([
      { itemKey: 'habit:h1', title: 'Stretch', startTime: '07:30:00', lateSinceDateKey: '2026-03-05' },
    ]);
  });

  it('task with three undone sessions → one candidate, lateSince = earliest session date', () => {
    const blocks = [
      taskBlock({ id: 'tb1', start_date: '2026-03-07', start_time: '10:00:00' }),
      taskBlock({ id: 'tb2', start_date: '2026-03-05', start_time: '12:00:00' }),
      taskBlock({ id: 'tb3', start_date: '2026-03-08', start_time: '08:00:00' }),
    ];
    const candidates = buildNudgeCandidates(input({ blocks }));
    expect(candidates).toEqual([{ itemKey: 'task:t1', title: 'Write report', startTime: '08:00:00', lateSinceDateKey: '2026-03-05' }]);
    expect(nudgesAt(candidates, '2026-03-10T07:55:00Z', '2026-03-10T08:00:00Z')).toEqual([
      expect.objectContaining({ occurrenceKey: 'nudge:task:t1:2026-03-10', itemKey: 'task:t1', daysLate: 5 }),
    ]);
  });
});

describe('fix round 1 — unknown done state is skipped, not guessed (I3)', () => {
  const beforeStart = [new Date('2026-03-10T08:45:00Z'), new Date('2026-03-10T08:55:00Z')] as const;
  const afterStart = [new Date('2026-03-10T09:25:00Z'), new Date('2026-03-10T09:35:00Z')] as const;

  it('history unavailable → no nudges', () => {
    expect(buildNudgeCandidates(input({ historyLoaded: false }))).toEqual([]);
  });

  it('history unavailable → before-start block reminders kept, after-start skipped', () => {
    const blocks = [block({ reminder_offsets: [10, -30] })];
    const occurrences = expandBlockOccurrencesWithDone(input({ blocks, historyLoaded: false }), TODAY, TODAY);
    expect(occurrences).toEqual([expect.objectContaining({ dateKey: TODAY, reminderOffsets: [10] })]);
    expect(occurrences[0]?.isDone).not.toBe(true);
    expect(collectDuePlannerReminders(occurrences, 'UTC', ...beforeStart).map((r) => r.offsetMinutes)).toEqual([10]);
    expect(collectDuePlannerReminders(occurrences, 'UTC', ...afterStart)).toEqual([]);
  });

  it('unknown task row → its after-start reminder is skipped, before-start kept', () => {
    const blocks = [taskBlock({ start_date: TODAY, reminder_offsets: [10, -30] })];
    const occurrences = expandBlockOccurrencesWithDone(input({ blocks, tasks: [] }), TODAY, TODAY);
    expect(collectDuePlannerReminders(occurrences, 'UTC', ...beforeStart).map((r) => r.offsetMinutes)).toEqual([10]);
    expect(collectDuePlannerReminders(occurrences, 'UTC', ...afterStart)).toEqual([]);
  });
});

describe('fix round 1 — 60-day cap for non-daily habits (M2)', () => {
  it('Monday-only habit never done for 90 days → N stays 60 as the window slides', () => {
    const habits = new Map([['h1', habit({ schedule_type: 'specific_days', schedule_config: { days: [1] } })]]);
    for (const [todayKey, nowIso] of [[TODAY, '2026-03-10T09:00:00Z'], ['2026-03-17', '2026-03-17T09:00:00Z']]) {
      const candidates = buildNudgeCandidates(input({ habits, todayKey }));
      const nudge = collectDueNudges(candidates, 'UTC', new Date(Date.parse(nowIso) - 60_000), new Date(nowIso));
      expect(nudge[0]?.daysLate, todayKey).toBe(60);
    }
  });

  it('habit first day inside the window still counts from its first missed date', () => {
    const habits = new Map([['h1', habit({ schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-02-01T00:00:00Z' })]]);
    expect(buildNudgeCandidates(input({ habits }))[0]?.lateSinceDateKey).toBe('2026-02-02');
  });
});

describe("fix round 1 — nudge time follows today's occurrence (M6)", () => {
  it("uses today's re-timed occurrence start time", () => {
    const blockExceptions = [{ block_id: 'b1', original_date: TODAY, is_skipped: false, moved_date: null, start_time: '14:00:00' }];
    expect(buildNudgeCandidates(input({ blockExceptions }))[0]?.startTime).toBe('14:00:00');
  });

  it("uses an occurrence moved into today, and the block time when today's occurrence moved away", () => {
    const movedIn = [{ block_id: 'b1', original_date: '2026-03-12', is_skipped: false, moved_date: TODAY, start_time: '06:15:00' }];
    expect(buildNudgeCandidates(input({ blockExceptions: movedIn }))[0]?.startTime).toBe('06:15:00');
    const movedAway = [{ block_id: 'b1', original_date: TODAY, is_skipped: false, moved_date: '2026-03-11', start_time: '06:15:00' }];
    expect(buildNudgeCandidates(input({ blockExceptions: movedAway }))[0]?.startTime).toBe('09:00:00');
  });
});

describe('final fix wave — at-start reminder and nudge for the same item merge (I3)', () => {
  // Habit missed since 2026-03-05 (5 days late); today's block starts 09:00 UTC.
  const tick = [new Date('2026-03-10T08:55:00Z'), new Date('2026-03-10T09:00:00Z')] as const;
  const plan = (sources: NudgeSourceInput, prev: Date = tick[0], now: Date = tick[1]) => mergeAtStartNudges(
    collectDuePlannerReminders(expandBlockOccurrencesWithDone(sources, TODAY, TODAY), 'UTC', prev, now),
    collectDueNudges(buildNudgeCandidates(sources), 'UTC', prev, now),
    TODAY, 'UTC',
  );
  const history = { habitCompletions: [done('2026-03-03'), done('2026-03-04')] };

  it('at-start reminder + nudge same tick → one combined push', () => {
    const pushes = plan(input({ blocks: [block({ reminder_offsets: [0] })], ...history }));
    expect(pushes.reminders).toEqual([]);
    expect(pushes.nudges).toEqual([]);
    expect(pushes.combined).toHaveLength(1);
    expect(pushes.combined[0]?.reminder).toMatchObject({ occurrenceKey: `habit:b1:${TODAY}`, offsetMinutes: 0, itemKey: 'habit:h1' });
    expect(pushes.combined[0]?.nudge).toMatchObject({ occurrenceKey: `nudge:habit:h1:${TODAY}`, daysLate: 5 });
    const start = new Date(pushes.combined[0]!.reminder.startsAtIso);
    expect(formatStartingLateBody(start, tick[1], 'UTC', 5)).toBe('Starting now · Late 5 days');
    expect(formatStartingLateBody(start, tick[1], 'UTC', 1)).toBe('Starting now · Late 1 day');
  });

  it('nudge alone (no at-start offset) → nudge only', () => {
    const pushes = plan(input({ blocks: [block({ reminder_offsets: [10] })], ...history }));
    expect(pushes).toEqual({ reminders: [], combined: [], nudges: [expect.objectContaining({ itemKey: 'habit:h1', daysLate: 5 })] });
  });

  it('reminder alone (item on time) → reminder only', () => {
    const pushes = plan(input({ blocks: [block({ reminder_offsets: [0] })], habitCompletions: [done('2026-03-09')] }));
    expect(pushes).toEqual({ nudges: [], combined: [], reminders: [expect.objectContaining({ occurrenceKey: `habit:b1:${TODAY}`, offsetMinutes: 0 })] });
  });

  it('a different item\'s at-start reminder is not merged', () => {
    const blocks = [block({ reminder_offsets: [10] }), taskBlock({ start_date: TODAY, reminder_offsets: [0] })];
    const pushes = plan(input({ blocks, ...history }));
    expect(pushes.combined).toEqual([]);
    expect(pushes.reminders.map((r) => r.itemKey)).toEqual(['task:t1']);
    expect(pushes.nudges.map((n) => n.itemKey)).toEqual(['habit:h1']);
  });

  it('only an offset-0 reminder for today is merged with the nudge', () => {
    const sources = input({ blocks: [block({ reminder_offsets: [0] })], ...history });
    const [reminder] = collectDuePlannerReminders(expandBlockOccurrencesWithDone(sources, TODAY, TODAY), 'UTC', ...tick);
    const nudges = collectDueNudges(buildNudgeCandidates(sources), 'UTC', ...tick);
    const before = { ...reminder!, offsetMinutes: 10 };
    const tomorrow = { ...reminder!, startsAtIso: '2026-03-11T09:00:00.000Z' };
    for (const other of [before, tomorrow]) {
      const pushes = mergeAtStartNudges([other], nudges, TODAY, 'UTC');
      expect(pushes.combined).toEqual([]);
      expect(pushes.reminders).toEqual([other]);
      expect(pushes.nudges).toEqual(nudges);
    }
  });
});

describe('final fix wave — nudge across a DST change (M9)', () => {
  it('Europe/London habit missed across the last Sunday of October 2026 → whole local days, nudge at local start', () => {
    // BST ends Sun 2026-10-25 02:00 local. Last done Thu 2026-10-22; first miss Fri 10-23; today Tue 10-27 (GMT).
    const tz = 'Europe/London';
    const todayKey = '2026-10-27';
    const sources = input({
      todayKey, timeZone: tz,
      blocks: [block({ start_date: '2026-10-01', start_time: '09:00:00' })],
      habitCompletions: [done('2026-10-21'), done('2026-10-22')],
    });
    const candidates = buildNudgeCandidates(sources);
    expect(candidates).toEqual([expect.objectContaining({ itemKey: 'habit:h1', lateSinceDateKey: '2026-10-23' })]);
    // 09:00 GMT is 09:00 UTC after the change (it was 08:00 UTC under BST).
    expect(collectDueNudges(candidates, tz, new Date('2026-10-27T07:55:00Z'), new Date('2026-10-27T08:00:00Z'))).toEqual([]);
    const due = collectDueNudges(candidates, tz, new Date('2026-10-27T08:55:00Z'), new Date('2026-10-27T09:00:00Z'));
    expect(due).toEqual([expect.objectContaining({ occurrenceKey: `nudge:habit:h1:${todayKey}`, daysLate: 4, fireAtIso: '2026-10-27T09:00:00.000Z' })]);
  });
});
