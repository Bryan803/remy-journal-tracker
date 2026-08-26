import { describe, expect, it } from 'vitest';
import { assignPlannerOverlapLanes } from '@/lib/planner/overlap';
import type { PlannerOccurrence } from '@/types/planner';

function occurrence(id: string, startTime: string, durationMinutes: number): PlannerOccurrence {
  return {
    id, occurrenceKey: id, sourceId: id, kind: 'event', title: id,
    dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false,
    startTime, durationMinutes, colorToken: 'sage', calendarId: 'calendar', reminderOffsets: [],
  };
}

describe('assignPlannerOverlapLanes', () => {
  it('uses side-by-side lanes only for intersecting items', () => {
    const result = assignPlannerOverlapLanes([
      occurrence('a', '08:00', 120), occurrence('b', '09:00', 60), occurrence('c', '10:00', 60),
    ]);
    expect(result.find((item) => item.id === 'a')).toMatchObject({ lane: 0, laneCount: 2, hasConflict: true });
    expect(result.find((item) => item.id === 'b')).toMatchObject({ lane: 1, laneCount: 2, hasConflict: true });
    expect(result.find((item) => item.id === 'c')).toMatchObject({ lane: 0, laneCount: 1, hasConflict: false });
  });
});
