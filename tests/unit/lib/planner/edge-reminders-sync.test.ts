import { describe, expect, it } from 'vitest';
import { collectDuePlannerReminders as appCollect } from '@/lib/planner/reminders';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import {
  collectDuePlannerReminders as edgeCollect,
  expandBlockOccurrences,
  expandEventOccurrences,
  type EdgeHabit,
  type ReminderOccurrence,
} from '../../../../supabase/functions/_shared/reminders';
import type { PlannerOccurrence, PlannerBlock, PlannerEvent, PlannerCalendar, PlannerBlockException, PlannerEventException } from '@/types/planner';
import type { Habit, DayTask } from '@/types/database';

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

describe('edge occurrence expansion matches buildPlannerOccurrences', () => {
  const tz = 'Asia/Jakarta';
  const habit = {
    id: 'h1', user_id: 'u', category_id: null, name: 'Clock-In', description: null, type: 'yes_no',
    target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1, 2, 3, 4, 5] },
    is_active: true, created_at: '2026-09-01T00:00:00Z', updated_at: '',
  } as unknown as Habit;
  const task = { id: 't1', name: 'Write report' } as DayTask;
  const blocks: PlannerBlock[] = [
    { id: 'b1', user_id: 'u', source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2026-09-28', start_time: '08:00:00', duration_minutes: 30, reminder_offsets: [10], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' },
    { id: 'b2', user_id: 'u', source_type: 'task', task_id: 't1', habit_id: null, start_date: '2026-10-28', start_time: '14:00:00', duration_minutes: 60, reminder_offsets: [0, 15], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' },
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
});
