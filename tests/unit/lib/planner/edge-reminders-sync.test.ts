import { describe, expect, it } from 'vitest';
import { collectDuePlannerReminders as appCollect } from '@/lib/planner/reminders';
import { collectDuePlannerReminders as edgeCollect, type ReminderOccurrence } from '../../../../supabase/functions/_shared/reminders';
import type { PlannerOccurrence } from '@/types/planner';

/**
 * The Edge Function copies the pure reminder logic into supabase/functions/_shared (Deno can't
 * import @/ aliases). This asserts both implementations produce identical due reminders, so the
 * copy can't silently drift from the app source.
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

  const prev = new Date('2026-08-25T08:00:00Z');
  const now = new Date('2026-08-25T09:00:00Z');

  it('produces identical output for the same window', () => {
    const app = appCollect([appOccurrence], 'Asia/Jakarta', prev, now);
    const edge = edgeCollect([edgeOccurrence], 'Asia/Jakarta', prev, now);
    expect(edge).toEqual(app);
  });
});
