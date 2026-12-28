import { describe, expect, it } from 'vitest';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import type { DayTask, Habit } from '@/types/database';
import type { PlannerBlock, PlannerBlockException, PlannerCalendar, PlannerEvent, PlannerEventException } from '@/types/planner';

const calendar: PlannerCalendar = { id: 'calendar', user_id: 'user', name: 'Personal', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false, created_at: '', updated_at: '' };
const event: PlannerEvent = { id: 'event', user_id: 'user', calendar_id: 'calendar', title: 'Work', is_all_day: false, start_date: '2026-08-24', start_time: '08:00', duration_minutes: 540, all_day_duration_days: 1, location: null, notes: null, recurrence: { frequency: 'WEEKLY', byWeekday: ['MO', 'TU', 'WE', 'TH', 'FR'] }, recurrence_until: null, reminder_offsets: [30], created_at: '', updated_at: '' };

describe('buildPlannerOccurrences', () => {
  it('applies moved and cancelled event exceptions by original date', () => {
    const items = buildPlannerOccurrences({ calendars: [calendar], events: [event], eventExceptions: [
      { id: 'x1', user_id: 'user', event_id: 'event', original_date: '2026-08-25', is_cancelled: true, override_data: null, moved_date: null, created_at: '', updated_at: '' },
      { id: 'x2', user_id: 'user', event_id: 'event', original_date: '2026-08-26', is_cancelled: false, override_data: { start_date: '2026-08-27', start_time: '10:00' }, moved_date: '2026-08-27', created_at: '', updated_at: '' },
    ], blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'Asia/Jakarta' });
    expect(items.map((item) => [item.dateKey, item.startTime])).toEqual([
      ['2026-08-24', '08:00'], ['2026-08-27', '08:00'], ['2026-08-27', '10:00'], ['2026-08-28', '08:00'],
    ]);
  });

  it('keeps multiple task sessions separate from the task due date', () => {
    const task = { id: 'task', user_id: 'user', name: 'Draft report', task_date: '2026-08-24', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' } satisfies DayTask;
    const block = (id: string, date: string): PlannerBlock => ({ id, user_id: 'user', source_type: 'task', task_id: 'task', habit_id: null, start_date: date, start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' });
    const items = buildPlannerOccurrences({ calendars: [], events: [], eventExceptions: [], blocks: [block('one', '2026-08-25'), block('two', '2026-08-27')], blockExceptions: [], tasks: [task], habits: [], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC' });
    expect(items.map((item) => item.dateKey)).toEqual(['2026-08-25', '2026-08-27']);
    expect(task.task_date).toBe('2026-08-24');
  });

  it('uses preferred weekdays for weekly-quota habit blocks', () => {
    const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Exercise', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 2 }, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const block: PlannerBlock = { id: 'block', user_id: 'user', source_type: 'habit', task_id: null, habit_id: 'habit', start_date: '2026-08-24', start_time: '07:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [1, 4], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const items = buildPlannerOccurrences({ calendars: [], events: [], eventExceptions: [], blocks: [block], blockExceptions: [], tasks: [], habits: [habit], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC' });
    expect(items.map((item) => item.dateKey)).toEqual(['2026-08-24', '2026-08-27']);
  });

  it('normalizes read-only external events in the profile timezone', () => {
    const items = buildPlannerOccurrences({
      calendars: [], events: [], eventExceptions: [], blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [],
      externalConnections: [{ id: 'connection', user_id: 'user', provider: 'google', provider_account_id: 'account', account_email: 'me@example.com', account_name: 'Me', token_expires_at: null, scopes: [], status: 'active', last_sync_at: null, last_error: null, created_at: '', updated_at: '' }],
      externalCalendars: [{ id: 'external-calendar', user_id: 'user', connection_id: 'connection', provider_calendar_id: 'primary', name: 'Work', color_token: 'sky', provider_color: null, calendar_timezone: 'UTC', is_visible: true, is_private: false, is_primary: true, is_read_only: true, created_at: '', updated_at: '' }],
      externalEvents: [{ id: 'external-event', user_id: 'user', connection_id: 'connection', external_calendar_id: 'external-calendar', provider_event_id: 'remote', title: 'Remote meeting', is_all_day: false, start_at: '2026-08-25T01:00:00Z', end_at: '2026-08-25T02:30:00Z', start_date: null, end_date: null, location: null, notes: null, web_url: 'https://calendar.google.com/event', is_private: false, provider_updated_at: null, created_at: '', updated_at: '' }],
      rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'Asia/Jakarta',
    });
    expect(items).toEqual([expect.objectContaining({ kind: 'external', startTime: '08:00', durationMinutes: 90, isReadOnly: true, providerLabel: 'Google Calendar' })]);
  });

  it('keeps habit blocks flagged on break days alongside task blocks and events', () => {
    const daily = { id: 'daily', user_id: 'user', category_id: null, name: 'Stretch', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const weekly = { ...daily, id: 'weekly', name: 'Exercise', schedule_type: 'times_per_week', schedule_config: { times: 2 } } satisfies Habit;
    const habitBlock = (id: string, habitId: string, quota: number[] = []): PlannerBlock => ({ id, user_id: 'user', source_type: 'habit', task_id: null, habit_id: habitId, start_date: '2026-08-24', start_time: '07:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: quota, is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' });
    const taskBlock: PlannerBlock = { id: 'task-block', user_id: 'user', source_type: 'task', task_id: 'task', habit_id: null, start_date: '2026-08-25', start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const items = buildPlannerOccurrences({
      calendars: [calendar], events: [event], eventExceptions: [], blocks: [habitBlock('d', 'daily'), habitBlock('w', 'weekly', [2, 4]), taskBlock], blockExceptions: [], tasks: [], habits: [daily, weekly], notes: [],
      rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC', breakDays: new Set(['2026-08-25', '2026-08-26']),
    });
    const datesOf = (kind: string, id?: string) => items.filter((item) => item.kind === kind && (!id || item.sourceId === id)).map((item) => item.dateKey);
    expect(datesOf('habit', 'd')).toEqual(['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30']);
    expect(items.filter((item) => item.isBreakDay).map((item) => item.dateKey)).toEqual(['2026-08-25', '2026-08-25', '2026-08-26']);
    expect(datesOf('habit', 'w')).toEqual(['2026-08-25', '2026-08-27']);
    expect(datesOf('task')).toEqual(['2026-08-25']);
    expect(datesOf('event')).toContain('2026-08-25');
  });

  it('flags only real clashes with events and leaves lane layout to the grid', () => {
    const single: PlannerEvent = { ...event, recurrence: null, start_date: '2026-08-25', start_time: '09:00', duration_minutes: 60, title: 'Team sync' };
    const block = (id: string, source_type: 'task' | 'habit', start_time: string): PlannerBlock => ({ id, user_id: 'user', source_type, task_id: source_type === 'task' ? 'task' : null, habit_id: source_type === 'habit' ? 'habit' : null, start_date: '2026-08-25', start_time, duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' });
    const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Stretch', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const items = buildPlannerOccurrences({
      calendars: [calendar], events: [single], eventExceptions: [], blocks: [block('t', 'task', '09:30'), block('h', 'habit', '07:30')], blockExceptions: [], tasks: [], habits: [habit], notes: [],
      rangeStart: '2026-08-25', rangeEnd: '2026-08-25', timeZone: 'UTC',
    });
    const byKind = (kind: string) => items.find((item) => item.kind === kind)!;
    expect(byKind('event')).toMatchObject({ hasConflict: true, conflictsWith: ['task:t:2026-08-25'] });
    expect(byKind('task')).toMatchObject({ hasConflict: true, conflictsWith: ['event:event:2026-08-25'] });
    expect(byKind('habit')).toMatchObject({ hasConflict: false, conflictsWith: [] });
    expect(items.every((item) => !('lane' in item) && !('laneCount' in item))).toBe(true);
  });

  it('judges a moved habit block by its final date: flags a move onto a break and clears the flag for a move off it', () => {
    const daily = { id: 'daily', user_id: 'user', category_id: null, name: 'Stretch', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const block: PlannerBlock = { id: 'd', user_id: 'user', source_type: 'habit', task_id: null, habit_id: 'daily', start_date: '2026-08-24', start_time: '07:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const move = (id: string, original_date: string, moved_date: string) => ({ id, user_id: 'user', block_id: 'd', original_date, moved_date, start_time: null, duration_minutes: null, is_skipped: false, keep_in_place: false, created_at: '', updated_at: '' });
    const items = buildPlannerOccurrences({
      calendars: [], events: [], eventExceptions: [], blocks: [block],
      // 24 Aug (normal) moved onto 25 Aug (break); 26 Aug (break) moved off to 28 Aug.
      blockExceptions: [move('m1', '2026-08-24', '2026-08-25'), move('m2', '2026-08-26', '2026-08-28')],
      tasks: [], habits: [daily], notes: [],
      rangeStart: '2026-08-24', rangeEnd: '2026-08-28', timeZone: 'UTC', breakDays: new Set(['2026-08-25', '2026-08-26']),
    });
    expect(items.map((item) => item.dateKey)).toEqual(['2026-08-25', '2026-08-25', '2026-08-27', '2026-08-28', '2026-08-28']);
    expect(items.filter((item) => item.isBreakDay).map((item) => item.dateKey)).toEqual(['2026-08-25', '2026-08-25']);
  });

  it('marks items hidden by the privacy lock (private calendar, external event or calendar, habit, note) as isPrivate', () => {
    const privateCalendar: PlannerCalendar = { ...calendar, id: 'private-calendar', is_private: true };
    const single: PlannerEvent = { ...event, recurrence: null, start_date: '2026-08-25', start_time: '09:00', duration_minutes: 60 };
    const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Therapy', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, is_private: true, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const habitBlock: PlannerBlock = { id: 'hb', user_id: 'user', source_type: 'habit', task_id: null, habit_id: 'habit', start_date: '2026-08-25', start_time: '07:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const externalCalendar = (id: string, isPrivate: boolean) => ({ id, user_id: 'user', connection_id: 'connection', provider_calendar_id: id, name: id, color_token: 'sky' as const, provider_color: null, calendar_timezone: 'UTC', is_visible: true, is_private: isPrivate, is_primary: false, is_read_only: true, created_at: '', updated_at: '' });
    const externalEvent = (id: string, calendarId: string, isPrivate: boolean) => ({ id, user_id: 'user', connection_id: 'connection', external_calendar_id: calendarId, provider_event_id: id, title: id, is_all_day: false, start_at: '2026-08-25T12:00:00Z', end_at: '2026-08-25T13:00:00Z', start_date: null, end_date: null, location: null, notes: null, web_url: null, is_private: isPrivate, provider_updated_at: null, created_at: '', updated_at: '' });
    const items = buildPlannerOccurrences({
      calendars: [calendar, privateCalendar], events: [{ ...single, id: 'open' }, { ...single, id: 'secret', calendar_id: 'private-calendar' }], eventExceptions: [],
      blocks: [habitBlock], blockExceptions: [], tasks: [], habits: [habit], notes: [],
      externalConnections: [{ id: 'connection', user_id: 'user', provider: 'google', provider_account_id: 'account', account_email: null, account_name: null, token_expires_at: null, scopes: [], status: 'active', last_sync_at: null, last_error: null, created_at: '', updated_at: '' }],
      externalCalendars: [externalCalendar('work', false), externalCalendar('secret-calendar', true)],
      externalEvents: [externalEvent('ext-open', 'work', false), externalEvent('ext-private', 'work', true), externalEvent('ext-in-private-calendar', 'secret-calendar', false)],
      rangeStart: '2026-08-25', rangeEnd: '2026-08-25', timeZone: 'UTC',
    });
    const privacy = Object.fromEntries(items.map((item) => [item.sourceId, item.isPrivate === true]));
    expect(privacy).toEqual({ open: false, secret: true, hb: true, 'ext-open': false, 'ext-private': true, 'ext-in-private-calendar': true });
    expect(items.find((item) => item.sourceId === 'open')).not.toHaveProperty('isPrivate');
  });
});

describe('buildPlannerOccurrences for an ended series', () => {
  const daily: PlannerEvent = { ...event, start_time: '09:00', duration_minutes: 60, recurrence: { frequency: 'DAILY' } };
  const moved = (original_date: string, moved_date: string) => ({ id: original_date, user_id: 'user', event_id: 'event', original_date, is_cancelled: false, override_data: { start_date: moved_date }, moved_date, created_at: '', updated_at: '' });
  const dates = (series: PlannerEvent, eventExceptions: PlannerEventException[] = []) => buildPlannerOccurrences({
    calendars: [calendar], events: [series], eventExceptions, blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [],
    rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC',
  }).map((item) => item.dateKey);

  it('stops at the stored series end, or at the earlier end of its rule', () => {
    expect(dates({ ...daily, recurrence_until: '2026-08-25' })).toEqual(['2026-08-24', '2026-08-25']);
    expect(dates({ ...daily, recurrence: { frequency: 'DAILY', until: '2026-08-28' }, recurrence_until: '2026-08-25' })).toEqual(['2026-08-24', '2026-08-25']);
    expect(dates({ ...daily, recurrence: { frequency: 'DAILY', until: '2026-08-24' }, recurrence_until: '2026-08-26' })).toEqual(['2026-08-24']);
  });

  it('keeps an earlier occurrence moved past the end and drops one that belonged after it', () => {
    const ended = { ...daily, recurrence_until: '2026-08-25' };
    expect(dates(ended, [moved('2026-08-25', '2026-08-29')])).toEqual(['2026-08-24', '2026-08-29']);
    expect(dates({ ...ended, start_date: '2026-08-10', recurrence_until: '2026-08-20' }, [moved('2026-08-20', '2026-08-29')])).toEqual(['2026-08-29']);
    expect(dates(ended, [moved('2026-09-02', '2026-08-29')])).toEqual(['2026-08-24', '2026-08-25']);
  });
});

describe('buildPlannerOccurrences cleared occurrence text', () => {
  it('keeps a cleared location and notes cleared and falls back only when the field is missing', () => {
    const series: PlannerEvent = { ...event, recurrence: { frequency: 'DAILY' }, location: 'Office', notes: 'Bring report' };
    const override = (original_date: string, override_data: PlannerEventException['override_data']) => ({ id: original_date, user_id: 'user', event_id: 'event', original_date, is_cancelled: false, override_data, moved_date: null, created_at: '', updated_at: '' });
    const items = buildPlannerOccurrences({
      calendars: [calendar], events: [series], eventExceptions: [override('2026-08-24', { location: null, notes: null }), override('2026-08-25', { title: 'Renamed' })],
      blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-25', timeZone: 'UTC',
    });
    expect(items.map((item) => [item.location, item.notes])).toEqual([[null, null], ['Office', 'Bring report']]);
  });
});

describe('buildPlannerOccurrences blocks at the edges of the range', () => {
  const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Wind down', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
  const nightly: PlannerBlock = { id: 'night', user_id: 'user', source_type: 'habit', task_id: null, habit_id: 'habit', start_date: '2026-08-01', start_time: '23:30', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
  const sunday: PlannerBlock = { ...nightly, id: 'sunday', source_type: 'task', task_id: 'task', habit_id: null, start_date: '2026-08-23' };
  const change = (values: Partial<PlannerBlockException>): PlannerBlockException => ({ id: 'x', user_id: 'user', block_id: 'night', original_date: '2026-08-23', is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: false, created_at: '', updated_at: '', ...values });
  const spans = (block: PlannerBlock, blockExceptions: PlannerBlockException[] = [], rangeEnd = '2026-08-24') => buildPlannerOccurrences({
    calendars: [], events: [], eventExceptions: [], blocks: [block], blockExceptions, tasks: [], habits: [habit], notes: [],
    rangeStart: '2026-08-24', rangeEnd, timeZone: 'UTC',
  }).map((item) => [item.dateKey, item.endDateKey]);
  const night = (from: string, to: string) => [from, to];

  it('shows a session that runs past midnight into the range', () => {
    expect(spans(sunday)).toEqual([night('2026-08-23', '2026-08-24')]);
    expect(spans(nightly)).toEqual([night('2026-08-23', '2026-08-24'), night('2026-08-24', '2026-08-25')]);
  });

  it('leaves out a session that ends before the range, midnight included', () => {
    expect(spans({ ...sunday, duration_minutes: 30 })).toEqual([]);
    expect(spans({ ...sunday, start_time: '20:00' })).toEqual([]);
  });

  it('honours a skipped, moved, re-timed or resized session of the day before', () => {
    const monday = night('2026-08-24', '2026-08-25');
    expect(spans(nightly, [change({ is_skipped: true })])).toEqual([monday]);
    expect(spans(nightly, [change({ moved_date: '2026-08-20' })])).toEqual([monday]);
    expect(spans(nightly, [change({ start_time: '21:00' })])).toEqual([monday]);
    expect(spans(nightly, [change({ duration_minutes: 15 })])).toEqual([monday]);
    expect(spans({ ...sunday, duration_minutes: 30 }, [change({ block_id: 'sunday', duration_minutes: 120 })])).toEqual([night('2026-08-23', '2026-08-24')]);
  });

  it('shows a session moved to the night before the range and drops one moved out of it', () => {
    expect(spans({ ...sunday, start_date: '2026-09-10' }, [change({ block_id: 'sunday', original_date: '2026-09-10', moved_date: '2026-08-23' })])).toEqual([night('2026-08-23', '2026-08-24')]);
    expect(spans({ ...sunday, start_date: '2026-08-24' }, [change({ block_id: 'sunday', original_date: '2026-08-24', moved_date: '2026-09-10' })])).toEqual([]);
  });
});
