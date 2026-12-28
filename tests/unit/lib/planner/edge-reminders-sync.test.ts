import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { collectDueNudges as appNudges, collectDuePlannerReminders as appCollect, formatReminderBody as appBody, formatStartingLateBody as appStartingLate, mergeAtStartNudges as appMerge, reminderTtlSeconds as appTtl, type NudgeCandidate } from '@/lib/planner/reminders';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import { localDateTimeUtc } from '@/lib/planner/time';
import { buildPlannerReminderCuesFromWeek } from '@/lib/planner/reminders';
import { buildPlannerBlockTaskStatus, buildPlannerHabitCompletions } from '@/lib/planner/block-status';
import {
  collectDueNudges as edgeNudges,
  collectDuePlannerReminders as edgeCollect,
  formatReminderBody as edgeBody,
  formatStartingLateBody as edgeStartingLate,
  mergeAtStartNudges as edgeMerge,
  reminderTtlSeconds as edgeTtl,
  breakDaySet as edgeBreakDaySet,
  isHabitDueOnDate as edgeIsHabitDueOnDate,
  expandBlockOccurrences,
  expandEventOccurrences,
  type EdgeHabit,
  type ReminderOccurrence,
} from '../../../../supabase/functions/_shared/reminders';
import type { PlannerOccurrence, PlannerBlock, PlannerEvent, PlannerCalendar, PlannerBlockException, PlannerEventException } from '@/types/planner';
import type { Habit, DayTask, DayTaskState, HabitCompletion } from '@/types/database';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { getWeeklyQuotaProgress, isHabitDueOnDate as appIsHabitDueOnDate } from '@/lib/habits/schedule-rules';
import { breakDaySet as appBreakDaySet } from '@/lib/breaks';
import { applyDayTaskStateAsOf } from '@/lib/day-tasks/state';
import { isDayTaskComplete } from '@/lib/daily-progress';
import {
  isHabitEntryDone,
  isTaskStateDone,
  latestTaskState,
  weeklyQuotaProgress,
  buildNudgeCandidates,
  expandBlockOccurrencesWithDone,
  type NudgeSourceInput,
  type NudgeHabit,
  type NudgeHabitCompletion,
  type NudgeTask,
  type NudgeTaskState,
} from '../../../../supabase/functions/_shared/nudge-sources';

/**
 * The Edge Function copies the pure planner logic into supabase/functions/_shared (Deno can't
 * import @/ aliases). These assert the copy produces the same due reminders as the app, so it
 * can't silently drift.
 */
describe('edge _shared collectDuePlannerReminders stays in sync with the app version', () => {
  const base = {
    occurrenceKey: 'event:1:2026-08-25', title: 'Deep work', kind: 'event' as const,
    dateKey: '2026-08-25', isAllDay: false, startTime: '09:00', reminderOffsets: [30, 10],
  };
  const appOccurrence: PlannerOccurrence = {
    id: 'event:1', sourceId: '1', endDateKey: '2026-08-25', durationMinutes: 60,
    colorToken: 'sage', calendarId: 'calendar', ...base,
  };
  const edgeOccurrence: ReminderOccurrence = base;

  it('produces identical output for the same window', () => {
    const prev = new Date('2026-08-25T08:00:00Z');
    const now = new Date('2026-08-25T09:00:00Z');
    expect(edgeCollect([edgeOccurrence], 'Asia/Jakarta', prev, now)).toEqual(appCollect([appOccurrence], 'Asia/Jakarta', prev, now));
  });
});

describe('edge _shared send-time helpers stay in sync with the app version', () => {
  const start = new Date('2026-08-25T09:00:00Z');
  const nows = [
    '2026-08-25T08:00:00Z', '2026-08-25T08:57:30Z', '2026-08-25T08:59:30Z', '2026-08-25T09:00:00Z',
    '2026-08-25T09:00:59Z', '2026-08-25T09:05:30Z', '2026-08-26T08:59:00Z', '2026-08-26T09:00:00Z', '2026-08-28T09:00:00Z',
  ].map((iso) => new Date(iso));

  it('formatReminderBody returns equal values', () => {
    for (const tz of ['UTC', 'Asia/Jakarta', 'America/Los_Angeles']) {
      for (const now of nows) expect(edgeBody(start, now, tz)).toBe(appBody(start, now, tz));
    }
  });

  it('reminderTtlSeconds returns equal values', () => {
    for (const offset of [-5, 0, 1, 10, 60]) {
      for (const now of nows) expect(edgeTtl(start, now, offset)).toBe(appTtl(start, now, offset));
    }
  });

  it('collector drops a started positive-offset reminder in both copies', () => {
    const occ: ReminderOccurrence = {
      occurrenceKey: 'event:1:2026-08-25', title: 'Deep work', kind: 'event',
      dateKey: '2026-08-25', isAllDay: false, startTime: '09:00', reminderOffsets: [30, 0],
    };
    const prev = new Date('2026-08-25T08:00:00Z');
    const now = new Date('2026-08-25T09:00:00Z');
    const edge = edgeCollect([occ], 'UTC', prev, now);
    expect(edge.map((r) => r.offsetMinutes)).toEqual([0]);
    expect(edge[0]?.startsAtIso).toBe('2026-08-25T09:00:00.000Z');
  });
});

describe('edge _shared after-start reminders and nudges stay in sync with the app version', () => {
  it('collectors agree on a negative offset with isDone', () => {
    const base = {
      title: 'Write report', dateKey: '2026-08-25', isAllDay: false, startTime: '09:00', reminderOffsets: [-30, 10],
    };
    const appOccurrences: (PlannerOccurrence & { isDone?: boolean })[] = [
      { ...base, occurrenceKey: 'task:b1:2026-08-25', kind: 'task' as const, isDone: true, id: 'task:b1', sourceId: 'b1', endDateKey: '2026-08-25', durationMinutes: 60, colorToken: 'sage' as const, calendarId: null },
      { ...base, occurrenceKey: 'task:b2:2026-08-25', kind: 'task' as const, isDone: false, id: 'task:b2', sourceId: 'b2', endDateKey: '2026-08-25', durationMinutes: 60, colorToken: 'sage' as const, calendarId: null },
      { ...base, occurrenceKey: 'event:e1:2026-08-25', kind: 'event' as const, id: 'event:e1', sourceId: 'e1', endDateKey: '2026-08-25', durationMinutes: 60, colorToken: 'sage' as const, calendarId: 'c1' },
    ];
    const edgeOccurrences: ReminderOccurrence[] = appOccurrences.map(({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, isDone }) =>
      ({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, ...(isDone === undefined ? {} : { isDone }) }));
    for (const [prev, now] of [['2026-08-25T08:00:00Z', '2026-08-25T08:55:00Z'], ['2026-08-25T09:00:00Z', '2026-08-25T09:30:00Z']]) {
      const edge = edgeCollect(edgeOccurrences, 'UTC', new Date(prev), new Date(now));
      expect(edge).toEqual(appCollect(appOccurrences, 'UTC', new Date(prev), new Date(now)));
    }
    const afterStart = edgeCollect(edgeOccurrences, 'UTC', new Date('2026-08-25T09:00:00Z'), new Date('2026-08-25T09:30:00Z'));
    expect(afterStart.map((r) => r.occurrenceKey)).toEqual(['task:b2:2026-08-25', 'event:e1:2026-08-25']);
  });

  it('collectDueNudges returns equal arrays', () => {
    const candidates: NudgeCandidate[] = [
      { itemKey: 'habit:h1', title: 'Clock-In', startTime: '09:00:00', lateSinceDateKey: '2026-03-05' },
      { itemKey: 'task:t2', title: 'Write report', startTime: '09:00', lateSinceDateKey: null },
      { itemKey: 'habit:h3', title: 'Stretch', startTime: '06:00', lateSinceDateKey: '2026-03-08' },
      { itemKey: 'habit:h4', title: 'Read', startTime: '09:00', lateSinceDateKey: '2026-03-10' },
    ];
    const cases: [string, string, string][] = [
      ['UTC', '2026-03-10T08:59:00Z', '2026-03-10T09:00:00Z'],
      ['UTC', '2026-03-10T09:00:00Z', '2026-03-10T09:01:00Z'],
      ['Asia/Jakarta', '2026-03-09T22:00:00Z', '2026-03-10T03:00:00Z'],
      ['America/New_York', '2026-03-08T12:00:00Z', '2026-03-08T14:00:00Z'],
      ['America/New_York', '2026-03-07T13:00:00Z', '2026-03-07T15:00:00Z'],
    ];
    let total = 0;
    for (const [tz, prev, now] of cases) {
      const edge = edgeNudges(candidates, tz, new Date(prev), new Date(now));
      expect(edge).toEqual(appNudges(candidates, tz, new Date(prev), new Date(now)));
      total += edge.length;
    }
    expect(total).toBeGreaterThan(0);
  });

  it('at-start + nudge merge and combined body agree', () => {
    const base = { title: 'Stretch', isAllDay: false, startTime: '09:00', reminderOffsets: [0], isDone: false, itemKey: 'habit:h1' };
    const extra = { endDateKey: '2026-03-10', durationMinutes: 30, colorToken: 'sage' as const, calendarId: null };
    const appOccurrences: (PlannerOccurrence & { isDone?: boolean; itemKey?: string })[] = [
      { ...base, ...extra, occurrenceKey: 'habit:b1:2026-03-10', kind: 'habit', dateKey: '2026-03-10', id: 'habit:b1', sourceId: 'b1' },
      { ...base, ...extra, occurrenceKey: 'task:b2:2026-03-10', kind: 'task', dateKey: '2026-03-10', itemKey: 'task:t2', id: 'task:b2', sourceId: 'b2' },
      { ...base, ...extra, occurrenceKey: 'event:e1:2026-03-10', kind: 'event', dateKey: '2026-03-10', itemKey: undefined, id: 'event:e1', sourceId: 'e1' },
    ];
    const edgeOccurrences: ReminderOccurrence[] = appOccurrences.map(({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, isDone, itemKey }) =>
      ({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, isDone, ...(itemKey ? { itemKey } : {}) }));
    const candidates: NudgeCandidate[] = [
      { itemKey: 'habit:h1', title: 'Stretch', startTime: '09:00', lateSinceDateKey: '2026-03-07' },
      { itemKey: 'habit:h9', title: 'Read', startTime: '09:00', lateSinceDateKey: '2026-03-08' },
    ];
    const prev = new Date('2026-03-10T08:59:00Z');
    const now = new Date('2026-03-10T09:00:00Z');
    const app = appMerge(appCollect(appOccurrences, 'UTC', prev, now), appNudges(candidates, 'UTC', prev, now), '2026-03-10', 'UTC');
    const edge = edgeMerge(edgeCollect(edgeOccurrences, 'UTC', prev, now), edgeNudges(candidates, 'UTC', prev, now), '2026-03-10', 'UTC');
    expect(edge).toEqual(app);
    expect(edge.combined.map((c) => [c.reminder.occurrenceKey, c.nudge.occurrenceKey])).toEqual([['habit:b1:2026-03-10', 'nudge:habit:h1:2026-03-10']]);
    expect(edge.reminders.map((r) => r.occurrenceKey)).toEqual(['task:b2:2026-03-10', 'event:e1:2026-03-10']);
    expect(edge.nudges.map((n) => n.itemKey)).toEqual(['habit:h9']);
    const start = new Date('2026-03-10T09:00:00Z');
    for (const [at, days] of [[now, 3], [new Date('2026-03-10T09:02:00Z'), 1]] as const) {
      expect(edgeStartingLate(start, at, 'UTC', days)).toBe(appStartingLate(start, at, 'UTC', days));
    }
  });

  it('lateness.ts copies stay byte-identical', () => {
    expect(readFileSync('supabase/functions/_shared/lateness.ts', 'utf8')).toBe(readFileSync('src/lib/lateness.ts', 'utf8'));
  });
});

describe('edge occurrence expansion matches buildPlannerOccurrences', () => {
  const tz = 'Asia/Jakarta';
  const habit = {
    id: 'h1', user_id: 'u', category_id: null, name: 'Clock-In', description: null, type: 'yes_no',
    target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1, 2, 3, 4, 5] },
    is_active: true, created_at: '2026-09-01T00:00:00Z', updated_at: '',
  } as unknown as Habit;
  const task = { id: 't1', name: 'Write report' } as DayTask;
  const blocks: PlannerBlock[] = [
    { id: 'b1', user_id: 'u', source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2026-09-28', start_time: '08:00:00', duration_minutes: 30, reminder_offsets: [10], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' },
    { id: 'b2', user_id: 'u', source_type: 'task', task_id: 't1', habit_id: null, start_date: '2026-10-28', start_time: '14:00:00', duration_minutes: 60, reminder_offsets: [0, 15], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' },
  ];
  const blockExceptions = [
    { id: 'x1', user_id: 'u', block_id: 'b1', original_date: '2026-10-29', is_skipped: true, moved_date: null, start_time: null, duration_minutes: null, created_at: '', updated_at: '' },
    { id: 'x2', user_id: 'u', block_id: 'b1', original_date: '2026-10-28', is_skipped: false, moved_date: null, start_time: '09:30:00', duration_minutes: null, created_at: '', updated_at: '' },
  ] as PlannerBlockException[];
  const calendar = { id: 'c1', is_visible: true, color_token: 'sage' } as PlannerCalendar;
  const events = [
    { id: 'e1', calendar_id: 'c1', title: 'Standup', is_all_day: false, start_date: '2026-10-26', start_time: '10:00:00', duration_minutes: 15, all_day_duration_days: 1, location: null, notes: null, recurrence: { frequency: 'DAILY' }, recurrence_until: null, reminder_offsets: [5] },
  ] as unknown as PlannerEvent[];
  const eventExceptions = [
    { id: 'y1', user_id: 'u', event_id: 'e1', original_date: '2026-10-28', is_cancelled: true, override_data: null, moved_date: null },
  ] as unknown as PlannerEventException[];

  const rangeStart = '2026-10-27';
  const rangeEnd = '2026-10-30';
  const window = [new Date('2026-10-26T00:00:00Z'), new Date('2026-10-31T00:00:00Z')] as const;

  const strip = (reminders: ReturnType<typeof appCollect>) =>
    reminders.map(({ occurrenceKey, offsetMinutes, fireAtIso, title, kind }) => ({ occurrenceKey, offsetMinutes, fireAtIso, title, kind }))
      .sort((a, b) => a.fireAtIso.localeCompare(b.fireAtIso) || a.occurrenceKey.localeCompare(b.occurrenceKey));

  it('fires the same block + event reminders (skips, time overrides, cancellations honoured)', () => {
    const app = buildPlannerOccurrences({
      calendars: [calendar], events, eventExceptions, blocks, blockExceptions,
      tasks: [task], habits: [habit], notes: [], rangeStart, rangeEnd, timeZone: tz,
    });
    const edge = [
      ...expandEventOccurrences(events, eventExceptions, rangeStart, rangeEnd),
      ...expandBlockOccurrences(blocks, new Map([['h1', habit as unknown as EdgeHabit]]), new Map([['t1', 'Write report']]), blockExceptions, rangeStart, rangeEnd, tz),
    ];
    const appDue = strip(appCollect(app.filter((o) => o.dateKey >= rangeStart), tz, ...window));
    const edgeDue = strip(edgeCollect(edge.filter((o) => o.dateKey >= rangeStart), tz, ...window));
    expect(edgeDue).toEqual(appDue);
    // Sanity: the skipped habit day (10-29) and cancelled event day (10-28) are absent.
    expect(edgeDue.some((r) => r.occurrenceKey === 'habit:b1:2026-10-29')).toBe(false);
    expect(edgeDue.some((r) => r.occurrenceKey === 'event:e1:2026-10-28')).toBe(false);
    expect(edgeDue.some((r) => r.occurrenceKey === 'task:b2:2026-10-28')).toBe(true);
  });

  const eventDates = (series: Partial<PlannerEvent>, exceptions: PlannerEventException[] = [], from = rangeStart, to = rangeEnd) => {
    const event = { ...events[0], ...series };
    const inRange = (items: { occurrenceKey: string; dateKey: string }[]) => items.filter((o) => o.dateKey >= from && o.dateKey <= to).map((o) => [o.occurrenceKey, o.dateKey]);
    const app = inRange(buildPlannerOccurrences({
      calendars: [calendar], events: [event], eventExceptions: exceptions, blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [],
      rangeStart: from, rangeEnd: to, timeZone: tz,
    }));
    expect(inRange(expandEventOccurrences([event], exceptions, from, to))).toEqual(app);
    return app.map(([, dateKey]) => dateKey);
  };

  it('ends a series on the same day', () => {
    const moved = (original_date: string) => ({ id: original_date, user_id: 'u', event_id: 'e1', original_date, is_cancelled: false, override_data: { start_date: '2026-10-30' }, moved_date: '2026-10-30' }) as unknown as PlannerEventException;
    expect(eventDates({ recurrence_until: '2026-10-28' })).toEqual(['2026-10-27', '2026-10-28']);
    expect(eventDates({ recurrence: { frequency: 'DAILY', until: '2026-10-27' }, recurrence_until: '2026-10-29' })).toEqual(['2026-10-27']);
    expect(eventDates({ recurrence_until: '2026-10-28' }, [moved('2026-10-28')])).toEqual(['2026-10-27', '2026-10-30']);
    expect(eventDates({ recurrence_until: '2026-10-28' }, [moved('2026-11-02')])).toEqual(['2026-10-27', '2026-10-28']);
  });

  it('chooses the same set positions whatever the range', () => {
    const lastWeekday: Partial<PlannerEvent> = { start_date: '2026-09-15', recurrence: { frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [-1] } };
    expect(eventDates(lastWeekday, [], '2026-10-26', '2026-10-28')).toEqual([]);
    expect(eventDates(lastWeekday, [], '2026-10-28', '2026-10-31')).toEqual(['2026-10-30']);
    expect(eventDates({ start_date: '2026-10-02', recurrence: { frequency: 'MONTHLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPosition: [2] } }, [], '2026-10-01', '2026-10-31')).toEqual(['2026-10-02']);
  });
});

describe('edge _shared done predicates match the app', () => {
  const completionRows: NudgeHabitCompletion[] = [
    { habit_id: 'h', completed_date: '2026-03-10', completed: true, value: null, completed_time: null, tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: null, tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: true, value: 2, completed_time: null, tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: 3, completed_time: null, tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: 0, completed_time: null, tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: true, value: null, completed_time: '07:30:00', tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: '07:30:00', tracker_response: null, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: null, tracker_response: false, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: null, tracker_response: true, input_text: null, input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: null, tracker_response: null, input_text: 'note', input_image_url: null },
    { habit_id: 'h', completed_date: '2026-03-10', completed: false, value: null, completed_time: null, tracker_response: null, input_text: '', input_image_url: 'img.png' },
  ];
  const habitShapes: Pick<NudgeHabit, 'type' | 'tracker_mode' | 'target_value'>[] = [
    { type: 'yes_no', tracker_mode: 'choice', target_value: null },
    { type: 'count', tracker_mode: 'choice', target_value: 3 },
    { type: 'count', tracker_mode: 'choice', target_value: null },
    { type: 'timed', tracker_mode: 'choice', target_value: 3 },
    { type: 'timed', tracker_mode: 'choice', target_value: null },
    { type: 'time', tracker_mode: 'choice', target_value: null },
    { type: 'input', tracker_mode: 'choice', target_value: null },
    { type: 'tracker', tracker_mode: 'choice', target_value: null },
    { type: 'tracker', tracker_mode: 'number', target_value: null },
  ];

  it('isHabitEntryDone agrees with isHabitCompletionComplete for every habit type', () => {
    let doneCount = 0;
    for (const shape of habitShapes) {
      const appHabit = { id: 'h', name: 'H', schedule_type: 'daily', schedule_config: {}, created_at: '2026-01-01T00:00:00Z', ...shape } as unknown as Habit;
      for (const row of [undefined, ...completionRows]) {
        const appRow = row ? ({ id: 'c', created_at: '', ...row } as HabitCompletion) : undefined;
        const edge = isHabitEntryDone(shape, row);
        expect(edge, `${shape.type}/${shape.tracker_mode} ${JSON.stringify(row)}`).toBe(isHabitCompletionComplete(appHabit, appRow));
        if (edge) doneCount += 1;
      }
    }
    expect(doneCount).toBeGreaterThan(0);
  });

  it('isTaskStateDone + latestTaskState agree with applyDayTaskStateAsOf + isDayTaskComplete', () => {
    const state = (state_date: string, updated_at: string, fields: Partial<NudgeTaskState> = {}): NudgeTaskState => ({
      task_id: 't', state_date, current_value: null, completed_time: null, completed_at: null, updated_at, ...fields,
    });
    const states: NudgeTaskState[] = [
      state('2026-03-05', '2026-03-05T10:00:00Z', { current_value: 1 }),
      state('2026-03-07', '2026-03-07T10:00:00Z', { current_value: 3, completed_time: '08:00:00', completed_at: '2026-03-07T10:00:00Z' }),
      state('2026-03-07', '2026-03-07T09:00:00Z'),
      state('2026-03-09', '2026-03-09T10:00:00Z', { current_value: 2 }),
      { ...state('2026-03-06', '2026-03-06T10:00:00Z', { completed_at: '2026-03-06T10:00:00Z', current_value: 9 }), task_id: 'other' },
    ];
    const appStates = states.map((row, index) => ({ id: `s${index}`, user_id: 'u', submitted_at: null, created_at: '', ...row })) as DayTaskState[];
    const tasks: Pick<NudgeTask, 'type' | 'target_value'>[] = [
      { type: 'track', target_value: 3 }, { type: 'track', target_value: null }, { type: 'track', target_value: 2 },
      { type: 'time', target_value: null }, { type: 'yes_no', target_value: null },
    ];
    const dates = ['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'];
    const seen = new Set<boolean>();
    for (const shape of tasks) {
      const appTask = { id: 't', name: 'T', task_date: '2026-03-05', target_unit: null, current_value: 99, completed_time: '23:00:00', submitted_at: null, completed_at: '2026-01-01T00:00:00Z', ...shape } as unknown as DayTask;
      for (const dateKey of dates) {
        const edge = isTaskStateDone(shape, latestTaskState('t', states, dateKey));
        expect(edge, `${shape.type}/${shape.target_value} @ ${dateKey}`).toBe(isDayTaskComplete(applyDayTaskStateAsOf(appTask, appStates, dateKey)));
        seen.add(edge);
      }
    }
    expect([...seen].sort()).toEqual([false, true]);
  });
});

describe('edge _shared weekly quota count matches getWeeklyQuotaProgress', () => {
  it('weekStart, target and credited count agree', () => {
    const configs = [{ times: 3 }, { times: 1 }, {}, { times: 2.7 }, { times: 0 }];
    // 2026-03-07 is a Saturday: its first week has 2 days left, so a 3×/week target caps at 2 (B5 first-day cap).
    const createdAts = ['2026-01-01T00:00:00Z', '2026-03-04T12:00:00Z', '2026-03-04T20:00:00Z', '2026-03-07T12:00:00Z'];
    const breakSets: (Set<string> | undefined)[] = [
      undefined,
      new Set(['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']),
      new Set(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']),
    ];
    const rows: NudgeHabitCompletion[] = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-08', '2026-03-09', '2026-03-10']
      .map((completed_date, index) => ({
        habit_id: 'h', completed_date, completed: index % 3 !== 2, value: null, completed_time: null,
        tracker_response: null, input_text: null, input_image_url: null,
      }));
    rows.push({ ...rows[0], habit_id: 'other', completed_date: '2026-03-06' });
    let nonZero = 0;
    const adjusted = new Set<string>();
    for (const schedule_config of configs) {
      for (const created_at of createdAts) {
        for (const tz of ['UTC', 'Asia/Jakarta']) {
          const shape = { id: 'h', type: 'yes_no', tracker_mode: 'choice', target_value: null, schedule_type: 'times_per_week' as const, schedule_config, created_at, name: 'Q' };
          const appRows = rows.map((row) => ({ id: 'c', created_at: '', ...row })) as HabitCompletion[];
          for (const dateKey of ['2026-03-01', '2026-03-04', '2026-03-08', '2026-03-10']) {
            for (const breakDays of breakSets) {
              const edge = weeklyQuotaProgress(shape, rows, dateKey, tz, breakDays);
              for (const allow_over_target of [false, true]) {
                const app = getWeeklyQuotaProgress({ ...shape, allow_over_target } as unknown as Habit, appRows, dateKey, tz, breakDays)!;
                const label = `${JSON.stringify(schedule_config)} ${created_at} ${tz} ${dateKey} breaks=${breakDays?.size ?? 0}`;
                expect(edge.weekStart, label).toBe(app.weekStart);
                expect(edge.target, label).toBe(app.target);
                expect(allow_over_target ? edge.doneCount : Math.min(edge.doneCount, edge.target), label).toBe(app.completed);
                if (app.target !== Math.max(1, Math.floor(schedule_config.times ?? 1))) adjusted.add(app.isBreakWeek ? 'break-week' : 'capped');
              }
              if (edge.doneCount > 0) nonZero += 1;
            }
          }
        }
      }
    }
    expect(nonZero).toBeGreaterThan(0);
    // The cases exercise both a capped target and a full-break week.
    expect([...adjusted].sort()).toEqual(['break-week', 'capped']);
  });
});

describe('edge _shared break days match the app', () => {
  const tz = 'UTC';
  // 2026-03-10 is a Tuesday.
  const breaks = new Set(['2026-03-09', '2026-03-10']);

  it('breakDaySet agrees', () => {
    const ranges = [
      { start_date: '2026-02-20', end_date: '2026-03-02' },
      { start_date: '2026-03-09', end_date: '2026-03-10' },
      { start_date: '2026-03-20', end_date: '2026-04-30' },
    ];
    for (const [start, end] of [['2026-03-01', '2026-03-31'], ['2026-03-09', '2026-03-09'], ['2026-04-01', '2026-04-03']]) {
      expect([...edgeBreakDaySet(ranges, start, end)].sort()).toEqual([...appBreakDaySet(ranges, start, end)].sort());
    }
    expect(edgeBreakDaySet(ranges, '2026-03-01', '2026-03-12')).toEqual(new Set(['2026-03-01', '2026-03-02', '2026-03-09', '2026-03-10']));
  });

  it('isHabitDueOnDate agrees and is never due on a break day', () => {
    const habits: EdgeHabit[] = [
      { id: 'd', name: 'D', schedule_type: 'daily', schedule_config: {}, created_at: '2026-01-01T00:00:00Z' },
      { id: 's', name: 'S', schedule_type: 'specific_days', schedule_config: { days: [1, 2, 4] }, created_at: '2026-01-01T00:00:00Z' },
      { id: 'x', name: 'X', schedule_type: 'every_x_days', schedule_config: { interval: 2, start_date: '2026-03-01' }, created_at: '2026-01-01T00:00:00Z' },
      { id: 'q', name: 'Q', schedule_type: 'times_per_week', schedule_config: {}, created_at: '2026-01-01T00:00:00Z' },
    ];
    for (const habit of habits) {
      for (const dateKey of ['2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12']) {
        for (const breakDays of [undefined, breaks]) {
          expect(edgeIsHabitDueOnDate(habit, dateKey, tz, breakDays), `${habit.id} ${dateKey}`).toBe(appIsHabitDueOnDate(habit as unknown as Habit, dateKey, tz, breakDays));
        }
      }
    }
    expect(edgeIsHabitDueOnDate(habits[0], '2026-03-10', tz)).toBe(true);
    expect(edgeIsHabitDueOnDate(habits[0], '2026-03-10', tz, breaks)).toBe(false);
  });

  const extra = { endDateKey: '2026-03-10', durationMinutes: 30, colorToken: 'sage' as const };
  const appOccurrences: (PlannerOccurrence & { isDone?: boolean; itemKey?: string })[] = [
    { ...extra, occurrenceKey: 'event:e1:2026-03-10', kind: 'event', dateKey: '2026-03-10', title: 'Trip', isAllDay: false, startTime: '09:00', reminderOffsets: [10, 60], id: 'event:e1', sourceId: 'e1', calendarId: 'c1' },
    { ...extra, occurrenceKey: 'habit:b1:2026-03-10', kind: 'habit', dateKey: '2026-03-10', title: 'Stretch', isAllDay: false, startTime: '09:00', reminderOffsets: [10, 60], isDone: false, itemKey: 'habit:h1', id: 'habit:b1', sourceId: 'b1', calendarId: null },
    { ...extra, occurrenceKey: 'task:b2:2026-03-10', kind: 'task', dateKey: '2026-03-10', title: 'Report', isAllDay: false, startTime: '09:00', reminderOffsets: [10, 60], isDone: false, itemKey: 'task:t1', id: 'task:b2', sourceId: 'b2', calendarId: null },
    // Not a break day: still reminds.
    { ...extra, endDateKey: '2026-03-11', occurrenceKey: 'habit:b1:2026-03-11', kind: 'habit', dateKey: '2026-03-11', title: 'Stretch', isAllDay: false, startTime: '08:00', reminderOffsets: [1440], isDone: false, itemKey: 'habit:h1', id: 'habit:b1', sourceId: 'b1', calendarId: null },
  ];
  const edgeOccurrences: ReminderOccurrence[] = appOccurrences.map(({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, isDone, itemKey }) =>
    ({ occurrenceKey, title, kind, dateKey, isAllDay, startTime, reminderOffsets, ...(isDone === undefined ? {} : { isDone }), ...(itemKey ? { itemKey } : {}) }));
  const prev = new Date('2026-03-10T07:00:00Z');
  const now = new Date('2026-03-10T08:55:00Z');

  it('events still remind on a break day; task and habit blocks stay silent', () => {
    const edge = edgeCollect(edgeOccurrences, tz, prev, now, breaks);
    expect(edge).toEqual(appCollect(appOccurrences, tz, prev, now, breaks));
    expect(edge.map((r) => `${r.occurrenceKey}@${r.offsetMinutes}`)).toEqual([
      'event:e1:2026-03-10@10', 'event:e1:2026-03-10@60', 'habit:b1:2026-03-11@1440',
    ]);
    // Without breaks every block reminder fires.
    expect(edgeCollect(edgeOccurrences, tz, prev, now)).toHaveLength(7);
    expect(appCollect(appOccurrences, tz, prev, now)).toHaveLength(7);
  });

  it('nudges are suppressed on a break day and their day count skips break days', () => {
    const candidates: NudgeCandidate[] = [{ itemKey: 'habit:h1', title: 'Stretch', startTime: '09:00', lateSinceDateKey: '2026-03-05' }];
    const nudgeNow = new Date('2026-03-10T09:00:00Z');
    expect(edgeNudges(candidates, tz, prev, nudgeNow)).toHaveLength(1);
    expect(edgeNudges(candidates, tz, prev, nudgeNow, breaks)).toEqual([]);
    expect(appNudges(candidates, tz, prev, nudgeNow, breaks)).toEqual([]);
    // The first day back (Wed 11): 6 calendar days minus the 2 break days.
    const prevBack = new Date('2026-03-11T08:00:00Z');
    const nowBack = new Date('2026-03-11T09:00:00Z');
    const edge = edgeNudges(candidates, tz, prevBack, nowBack, breaks);
    expect(edge).toEqual(appNudges(candidates, tz, prevBack, nowBack, breaks));
    expect(edge.map((n) => n.daysLate)).toEqual([4]);
  });

  it('task nudges skip breaks and exclude them from the late count', () => {
    const candidates = [{ itemKey: 'task:t', title: 'Report', startTime: '09:00', lateSinceDateKey: '2026-03-05' }];
    const at = new Date('2026-03-10T09:00Z');
    const edge = edgeNudges(candidates, tz, prev, at, breaks);
    expect(edge).toEqual(appNudges(candidates, tz, prev, at, breaks));
    expect(edge).toEqual([]);
    const nextDay = new Date('2026-03-11T09:00Z');
    const edgeBack = edgeNudges(candidates, tz, new Date('2026-03-11T08:59Z'), nextDay, breaks);
    expect(edgeBack).toEqual(appNudges(candidates, tz, new Date('2026-03-11T08:59Z'), nextDay, breaks));
    expect(edgeBack[0].daysLate).toBe(4);
  });

  it('pages user_breaks in a stable order (start_date, then id) (M4)', () => {
    const source = readFileSync('supabase/functions/send-reminders/index.ts', 'utf8');
    const query = source.slice(source.indexOf("from('user_breaks')"), source.indexOf('.range(from, to)', source.indexOf("from('user_breaks')")));
    expect(query).toContain(".order('start_date').order('id')");
  });
});


describe('all-day wall-clock reminders match in app and edge', () => {
  it.each(['2026-03-08', '2026-11-01'])('keeps every supported clock offset on DST day %s', (dateKey) => {
    const tz = 'America/New_York';
    for (const offset of [-1439, -1200, -540, -180, 0, 240, 900, 1440]) {
      const minutes = ((-offset % 1440) + 1440) % 1440;
      const day = offset > 0 ? new Date(Date.parse(`${dateKey}T00:00Z`) - 86400000).toISOString().slice(0, 10) : dateKey;
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      const now = localDateTimeUtc(day, time, tz);
      const prev = new Date(now.getTime() - 60000);
      const occurrence: PlannerOccurrence = { id: 'b', sourceId: 'b', occurrenceKey: `habit:b:${dateKey}`, kind: 'habit', title: 'Read', dateKey, endDateKey: dateKey, isAllDay: true, startTime: null, durationMinutes: null, colorToken: 'sage', calendarId: null, reminderOffsets: [offset] };
      const edge = edgeCollect([occurrence], tz, prev, now);
      expect(edge, `${dateKey} ${offset}`).toHaveLength(1);
      expect(edge).toEqual(appCollect([occurrence], tz, prev, now));
      expect(edgeCollect([occurrence], tz, now, new Date(now.getTime() + 60000))).toEqual([]);
    }
  });

  it.each([30, 0, -15])('done task stays silent at offset %s; unticking enables it', (offset) => {
    const now = new Date(Date.parse('2026-08-25T09:00Z') - offset * 60000);
    const prev = new Date(now.getTime() - 60000);
    const occurrence = { id: 'b', sourceId: 'b', occurrenceKey: 'task:b:2026-08-25', kind: 'task' as const, title: 'Read', dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false, startTime: '09:00', durationMinutes: 60, colorToken: 'sage' as const, calendarId: null, reminderOffsets: [offset], isDone: true };
    expect(edgeCollect([occurrence], 'UTC', prev, now)).toEqual([]);
    expect(appCollect([occurrence], 'UTC', prev, now)).toEqual([]);
    expect(edgeCollect([{ ...occurrence, isDone: false }], 'UTC', prev, now)).toHaveLength(1);
  });
});


describe('block reminder rules from loaded state', () => {
  const dateKey = '2026-03-10';
  const habit = { id: 'h', name: 'Read', type: 'yes_no', target_value: null, tracker_mode: null, is_active: true, schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] }, created_at: '2026-01-01T00:00Z' } as unknown as Habit;
  const block = { id: 'b', source_type: 'habit', habit_id: 'h', task_id: null, start_date: dateKey, start_time: '09:00', duration_minutes: 60, reminder_offsets: [30, 0, -15], quota_weekdays: [1, 2, 3, 4, 5], is_enabled: true, is_one_off: true, is_all_day: false } as PlannerBlock;
  const row = (day: string) => ({ habit_id: 'h', completed_date: day, completed: true, value: null, completed_time: null, tracker_response: null, input_text: null, input_image_url: null }) as HabitCompletion & NudgeHabitCompletion;
  const sources = (patch: Partial<NudgeSourceInput> = {}): NudgeSourceInput => ({ blocks: [block], habits: new Map([['h', habit as NudgeHabit]]), blockExceptions: [], tasks: [], taskStates: [], habitCompletions: [], historyLoaded: true, todayKey: dateKey, timeZone: 'UTC', ...patch });
  const appOccurrences = (input: NudgeSourceInput) => buildPlannerOccurrences({ blocks: input.blocks as PlannerBlock[], habits: [...input.habits.values()] as Habit[], blockExceptions: input.blockExceptions as PlannerBlockException[], calendars: [], events: [], eventExceptions: [], notes: [], tasks: input.tasks as DayTask[], rangeStart: dateKey, rangeEnd: dateKey, timeZone: 'UTC', breakDays: input.breakDays });
  const cueData = (input: NudgeSourceInput) => ({ blocks: input.blocks as PlannerBlock[], blockHabits: [...input.habits.values()] as Habit[], occurrences: appOccurrences(input), timeZone: 'UTC', breakDays: [...(input.breakDays ?? [])], blockTaskStatus: buildPlannerBlockTaskStatus(input.tasks as DayTask[], input.taskStates as DayTaskState[], dateKey), habitCompletions: input.historyLoaded ? buildPlannerHabitCompletions([...input.habits.values()] as Habit[], input.habitCompletions as HabitCompletion[], '2026-03-09', '2026-03-15') : undefined });

  it('one-off off-day occurrence matches the app and never creates a nudge', () => {
    const input = sources();
    const app = appOccurrences(input);
    const edge = expandBlockOccurrencesWithDone(input, dateKey, '2026-03-17');
    expect(edge).toHaveLength(1);
    expect(edge[0]).toMatchObject({ dateKey, isOneOff: true });
    const prev = new Date('2026-03-10T08:29Z');
    const now = new Date('2026-03-10T08:30Z');
    expect(edgeCollect(edge, 'UTC', prev, now).map(r => r.fireAtIso)).toEqual(appCollect(app, 'UTC', prev, now).map(r => r.fireAtIso));
    expect(buildNudgeCandidates(sources({ todayKey: '2026-03-17' }))).toEqual([]);
  });

  it.each([false, true])('date done hides push and Home/Planner cues (all-day=%s), unticking restores both', (is_all_day) => {
    for (const completed of [false, true]) {
      const input = sources({ blocks: [{ ...block, is_all_day, start_time: is_all_day ? '00:00' : '09:00', reminder_offsets: is_all_day ? [-510] : [30] }], habitCompletions: completed ? [row(dateKey)] : [] });
      const prev = new Date('2026-03-10T08:29Z');
      const now = new Date('2026-03-10T08:30Z');
      expect(edgeCollect(expandBlockOccurrencesWithDone(input, dateKey, dateKey), 'UTC', prev, now)).toHaveLength(completed ? 0 : 1);
      expect(buildPlannerReminderCuesFromWeek(cueData(input), now)).toHaveLength(completed ? 0 : 1);
    }
  });

  it('met weekly quota suppresses every later block unless over-target is enabled', () => {
    for (const allow_over_target of [false, true]) {
      const weekly = { ...habit, schedule_type: 'times_per_week' as const, schedule_config: { times: 1 }, allow_over_target };
      const input = sources({ habits: new Map([['h', weekly as NudgeHabit]]), blocks: [{ ...block, is_one_off: false, start_date: '2026-03-09', reminder_offsets: [30] }], habitCompletions: [row('2026-03-09')] });
      const prev = new Date('2026-03-10T08:29Z');
      const now = new Date('2026-03-10T08:30Z');
      expect(edgeCollect(expandBlockOccurrencesWithDone(input, dateKey, dateKey), 'UTC', prev, now)).toHaveLength(allow_over_target ? 1 : 0);
      expect(buildPlannerReminderCuesFromWeek(cueData(input), now)).toHaveLength(allow_over_target ? 1 : 0);
    }
  });

  it('tasks use state as of today for pushes and both cue loaders, including after unticking', () => {
    for (const completed_at of ['2026-03-09T08:00Z', null]) {
      const input = sources({ blocks: [{ ...block, source_type: 'task', habit_id: null, task_id: 't', reminder_offsets: [30] }], tasks: [{ id: 't', name: 'Report', type: 'yes_no', target_value: null }], taskStates: [{ task_id: 't', state_date: '2026-03-09', current_value: null, completed_time: null, completed_at, updated_at: '2026-03-09T08:00Z' }] });
      const prev = new Date('2026-03-10T08:29Z');
      const now = new Date('2026-03-10T08:30Z');
      expect(edgeCollect(expandBlockOccurrencesWithDone(input, dateKey, dateKey), 'UTC', prev, now)).toHaveLength(completed_at ? 0 : 1);
      expect(buildPlannerReminderCuesFromWeek(cueData(input), now)).toHaveLength(completed_at ? 0 : 1);
    }
  });

  it('preserves task cue visibility on breaks while suppressing task pushes', () => {
    const input = sources({ blocks: [{ ...block, source_type: 'task', habit_id: null, task_id: 't', reminder_offsets: [30] }], tasks: [{ id: 't', name: 'Report', type: 'yes_no', target_value: null }], breakDays: new Set([dateKey]) });
    const prev = new Date('2026-03-10T08:29Z');
    const now = new Date('2026-03-10T08:30Z');
    expect(edgeCollect(expandBlockOccurrencesWithDone(input, dateKey, dateKey), 'UTC', prev, now, input.breakDays)).toEqual([]);
    expect(appCollect(appOccurrences(input), 'UTC', prev, now, input.breakDays)).toEqual([]);
    expect(buildPlannerReminderCuesFromWeek(cueData(input), now)).toHaveLength(1);
  });

  it('unknown history preserves all-day clock reminders and drops timed after-start offsets', () => {
    const timed = expandBlockOccurrencesWithDone(sources({ historyLoaded: false }), dateKey, dateKey);
    expect(timed[0].reminderOffsets).toEqual([30, 0]);
    const input = sources({ historyLoaded: false, blocks: [{ ...block, is_all_day: true, start_time: '00:00', reminder_offsets: [-1439] }] });
    const allDay = expandBlockOccurrencesWithDone(input, dateKey, dateKey);
    expect(edgeCollect(allDay, 'UTC', new Date('2026-03-10T23:58Z'), new Date('2026-03-10T23:59Z'))).toHaveLength(1);
  });

  it('a moved habit is quiet on the landing break date in app and edge', () => {
    const input = sources({ blocks: [{ ...block, is_one_off: false }], breakDays: new Set([dateKey]), blockExceptions: [{ block_id: 'b', original_date: '2026-03-11', moved_date: dateKey, is_skipped: false, start_time: null }] });
    const edge = expandBlockOccurrencesWithDone(input, dateKey, dateKey);
    expect(edge[0]).toMatchObject({ dateKey, isBreakDay: true });
    const prev = new Date('2026-03-10T08:29Z');
    const now = new Date('2026-03-10T08:30Z');
    expect(edgeCollect(edge, 'UTC', prev, now)).toEqual([]);
    expect(appCollect(appOccurrences(input), 'UTC', prev, now)).toEqual([]);
    expect(buildPlannerReminderCuesFromWeek(cueData(input), now)).toEqual([]);
  });

  it.each([{ reminder_offsets: [] }, { reminder_offsets: [240] }, { reminder_offsets: [-1200, -510] }, { reminder_offsets: [0, -510] }])('all-day late nudge uses earliest on-day time or 09:00 ($reminder_offsets)', ({ reminder_offsets }) => {
    const input = sources({ blocks: [{ ...block, is_one_off: false, is_all_day: true, start_date: '2026-03-01', start_time: '00:00', reminder_offsets }], habits: new Map([['h', { ...habit, schedule_type: 'daily' } as NudgeHabit]]) });
    const expected = reminder_offsets.includes(0) ? '00:00' : reminder_offsets.includes(-510) ? '08:30' : '09:00';
    expect(buildNudgeCandidates(input)[0]?.startTime).toBe(expected);
  });

  it('all-day push bodies agree and describe dates in days', () => {
    const now = new Date('2026-03-10T09:00Z');
    for (const [start, body] of [['2026-03-10T00:00Z', 'Today'], ['2026-03-11T00:00Z', 'Tomorrow'], ['2026-03-13T00:00Z', 'In 3 days']]) {
      expect(edgeBody(new Date(start), now, 'UTC', true)).toBe(body);
      expect(appBody(new Date(start), now, 'UTC', true)).toBe(body);
    }
  });
});

describe('generated block occurrences agree in app and edge', () => {
  it('matches dates, times, break and done state for every block mode', () => {
    const todayKey = '2026-03-10';
    const day = (offset: number) => new Date(Date.parse(`${todayKey}T00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    let state = 7;
    const int = (min: number, max: number) => { state = (state * 48271) % 2147483647; return min + Math.floor((state / 2147483647) * (max - min + 1)); };
    const chance = (percent: number) => int(1, 100) <= percent;
    const weekdays = () => [0, 1, 2, 3, 4, 5, 6].filter(() => chance(50));
    const seen = new Set<string>();

    for (let run = 0; run < 600; run += 1) {
      const timeZone = ['UTC', 'Asia/Jakarta', 'America/New_York'][int(0, 2)];
      const schedule = [
        { schedule_type: 'daily', schedule_config: {} }, { schedule_type: 'specific_days', schedule_config: { days: weekdays() } },
        { schedule_type: 'every_x_days', schedule_config: { interval: int(1, 4), start_date: day(int(-20, 2)) } }, { schedule_type: 'times_per_week', schedule_config: { times: int(1, 4) } },
      ][int(0, 3)];
      const habit = { id: 'h', name: 'Read', type: 'yes_no', target_value: null, tracker_mode: null, is_active: true, allow_over_target: chance(40), created_at: `${day(int(-30, 1))}T23:30:00Z`, ...schedule } as unknown as Habit;
      const isAllDay = chance(50);
      const block = {
        id: 'b', source_type: 'habit', habit_id: 'h', task_id: null, start_date: day(int(-10, 2)), start_time: isAllDay ? '00:00:00' : '09:00:00', duration_minutes: isAllDay ? 1440 : 30,
        reminder_offsets: [30, -15], quota_weekdays: weekdays(), is_enabled: true, is_one_off: chance(35), is_all_day: isAllDay,
      } as PlannerBlock;
      const blockExceptions = (chance(60) ? [{ id: 'x', block_id: 'b', original_date: day(int(-3, 3)), is_skipped: chance(30), moved_date: chance(60) ? day(int(-2, 3)) : null, start_time: chance(50) ? '11:00:00' : null, duration_minutes: null }] : []) as PlannerBlockException[];
      const breakDays = new Set([-2, -1, 0, 1, 2].filter(() => chance(25)).map(day));
      const habitCompletions = Array.from({ length: 12 }, (_, index) => day(-index)).filter(() => chance(30)).map((completed_date) => (
        { habit_id: 'h', completed_date, completed: chance(85), value: null, completed_time: null, tracker_response: null, input_text: null, input_image_url: null }));
      const isDone = (dateKey: string) => isHabitCompletionComplete(habit, habitCompletions.find((row) => row.completed_date === dateKey) as HabitCompletion | undefined)
        || Boolean(!habit.allow_over_target && getWeeklyQuotaProgress(habit, habitCompletions as HabitCompletion[], dateKey, timeZone, breakDays)?.isMet);

      const app = buildPlannerOccurrences({
        calendars: [], events: [], eventExceptions: [], blocks: [block], blockExceptions, tasks: [], habits: [habit], notes: [], rangeStart: day(-1), rangeEnd: day(2), timeZone, breakDays,
      }).filter((item) => item.dateKey >= day(-1)).map((item) => [item.occurrenceKey, item.dateKey, item.isAllDay, item.startTime, Boolean(item.isBreakDay), Boolean(item.isOneOff), isDone(item.dateKey)]);
      const edge = expandBlockOccurrencesWithDone({
        blocks: [block], blockExceptions, habits: new Map([['h', habit as unknown as NudgeHabit]]), tasks: [], taskStates: [], habitCompletions, historyLoaded: true, todayKey, timeZone, breakDays,
      }, day(-1), day(2)).filter((item) => item.dateKey >= day(-1) && item.dateKey <= day(2)).map((item) => [item.occurrenceKey, item.dateKey, item.isAllDay, item.startTime, Boolean(item.isBreakDay), Boolean(item.isOneOff), item.isDone]);
      const byKey = (rows: typeof edge | typeof app) => [...rows].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      expect(byKey(edge), `case ${run}`).toEqual(byKey(app));
      for (const [, , allDay, , onBreak, oneOff, done] of edge) seen.add(`${allDay}${onBreak}${oneOff}${done}`);
    }
    // Every combination of all-day, break, one-off and done was exercised.
    expect([...seen].sort()).toHaveLength(16);
  });
});


describe('all-day push wording and nudge merging', () => {
  const occurrence = (dateKey: string, offset: number): PlannerOccurrence & { itemKey: string } => ({ id: 'b', sourceId: 'b', occurrenceKey: `habit:b:${dateKey}`, kind: 'habit', title: 'Read', dateKey, endDateKey: dateKey, isAllDay: true, startTime: null, durationMinutes: null, colorToken: 'sage', calendarId: null, reminderOffsets: [offset], itemKey: 'habit:h' });

  it('merges an on-day 09:00 reminder and its nudge, and keeps both dedupe keys', () => {
    const dateKey = '2026-03-10';
    const prev = new Date('2026-03-10T08:59Z');
    const now = new Date('2026-03-10T09:00Z');
    const candidates = [{ itemKey: 'habit:h', title: 'Read', startTime: '09:00', lateSinceDateKey: '2026-03-09' }];
    const app = appMerge(appCollect([occurrence(dateKey, -540)], 'UTC', prev, now), appNudges(candidates, 'UTC', prev, now), dateKey, 'UTC');
    const edge = edgeMerge(edgeCollect([occurrence(dateKey, -540)], 'UTC', prev, now), edgeNudges(candidates, 'UTC', prev, now), dateKey, 'UTC');
    expect(edge).toEqual(app);
    expect(edge.reminders).toEqual([]);
    expect(edge.nudges).toEqual([]);
    expect(edge.combined).toHaveLength(1);
    const { reminder, nudge } = edge.combined[0];
    expect([reminder.occurrenceKey, nudge.occurrenceKey]).toEqual(['habit:b:2026-03-10', 'nudge:habit:h:2026-03-10']);
    expect(edgeStartingLate(new Date(reminder.startsAtIso), now, 'UTC', nudge.daysLate, true, reminder.allDayDates)).toBe('Today · Late 1 day');
    expect(appStartingLate(new Date(reminder.startsAtIso), now, 'UTC', nudge.daysLate, true, reminder.allDayDates)).toBe('Today · Late 1 day');
  });

  it.each([
    { tz: 'UTC', dateKey: '2026-03-10', offset: -1439, fire: '2026-03-10T23:59Z', send: '2026-03-11T00:01Z', body: 'Today' },
    { tz: 'Africa/Cairo', dateKey: '2026-04-24', offset: -540, fire: '2026-04-24T06:00Z', send: '2026-04-24T06:01Z', body: 'Today' },
    { tz: 'Asia/Beirut', dateKey: '2026-03-29', offset: -540, fire: '2026-03-29T06:00Z', send: '2026-03-29T06:01Z', body: 'Today' },
    { tz: 'Africa/Cairo', dateKey: '2026-04-24', offset: 240, fire: '2026-04-23T18:00Z', send: '2026-04-23T18:01Z', body: 'Tomorrow' },
    { tz: 'UTC', dateKey: '2026-03-13', offset: 4320, fire: '2026-03-10T00:00Z', send: '2026-03-10T00:01Z', body: 'In 3 days' },
  ])('uses intended calendar dates ($tz, $dateKey, $offset)', ({ tz, dateKey, offset, fire, send, body }) => {
    const at = new Date(fire);
    const prev = new Date(at.getTime() - 60000);
    const now = new Date(send);
    const app = appCollect([occurrence(dateKey, offset)], tz, prev, now);
    const edge = edgeCollect([occurrence(dateKey, offset)], tz, prev, now);
    expect(edge).toEqual(app);
    expect(edge).toHaveLength(1);
    expect(edgeBody(new Date(edge[0].startsAtIso), now, tz, true, edge[0].allDayDates)).toBe(body);
    expect(appBody(new Date(app[0].startsAtIso), now, tz, true, app[0].allDayDates)).toBe(body);
  });
});
