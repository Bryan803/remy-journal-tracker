import { describe, expect, it } from 'vitest';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import type { DayTask, Habit } from '@/types/database';
import type { PlannerBlock, PlannerCalendar, PlannerEvent } from '@/types/planner';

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
    const task = { id: 'task', user_id: 'user', name: 'Draft report', task_date: '2026-08-24', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, created_at: '', updated_at: '' } satisfies DayTask;
    const block = (id: string, date: string): PlannerBlock => ({ id, user_id: 'user', source_type: 'task', task_id: 'task', habit_id: null, start_date: date, start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' });
    const items = buildPlannerOccurrences({ calendars: [], events: [], eventExceptions: [], blocks: [block('one', '2026-08-25'), block('two', '2026-08-27')], blockExceptions: [], tasks: [task], habits: [], notes: [], rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC' });
    expect(items.map((item) => item.dateKey)).toEqual(['2026-08-25', '2026-08-27']);
    expect(task.task_date).toBe('2026-08-24');
  });

  it('uses preferred weekdays for weekly-quota habit blocks', () => {
    const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Exercise', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 2 }, is_active: true, created_at: '2026-08-01T00:00:00Z', updated_at: '' } satisfies Habit;
    const block: PlannerBlock = { id: 'block', user_id: 'user', source_type: 'habit', task_id: null, habit_id: 'habit', start_date: '2026-08-24', start_time: '07:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [1, 4], is_enabled: true, created_at: '', updated_at: '' };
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
});
