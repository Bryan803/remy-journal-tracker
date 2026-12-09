import { describe, expect, it } from 'vitest';
import { layoutPlannerDay, type PlannerDayLayout } from '@/lib/planner/overlap';
import { segmentForDate } from '@/lib/planner/segments';
import { endDateForDuration } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

const TUE = '2026-08-25';
const WED = '2026-08-26';
const VERTICAL = { hourHeight: 64, minBlockPx: 28 };

function occurrence(key: string, startTime: string, durationMinutes: number, dateKey = TUE, kind: PlannerOccurrenceKind = 'event'): PlannerOccurrence {
  return {
    id: key, occurrenceKey: key, sourceId: key, kind, title: key,
    dateKey, endDateKey: durationMinutes > 0 ? endDateForDuration(dateKey, startTime, durationMinutes) : dateKey, isAllDay: false,
    startTime, durationMinutes, colorToken: 'sage', calendarId: 'calendar', reminderOffsets: [],
  };
}

/** Every pair of blocks whose on-screen extents intersect must occupy disjoint horizontal ranges. */
function expectNoVisualOverlap(items: PlannerOccurrence[], dateKey: string, layout: PlannerDayLayout, options: { hourHeight: number; minBlockPx: number }) {
  const minMinutes = options.minBlockPx / options.hourHeight * 60;
  const placed = items.flatMap((item) => {
    const segment = segmentForDate(item, dateKey);
    const slot = layout.get(item.occurrenceKey);
    if (!segment || !slot) return [];
    return [{
      key: item.occurrenceKey,
      start: segment.start,
      end: segment.start + Math.max(segment.duration, minMinutes),
      left: slot.lane / slot.laneCount,
      right: (slot.lane + slot.laneSpan) / slot.laneCount,
    }];
  });
  for (const a of placed) {
    for (const b of placed) {
      if (a.key >= b.key) continue;
      const timeOverlap = a.start < b.end && b.start < a.end;
      const columnOverlap = a.left < b.right - 1e-9 && b.left < a.right - 1e-9;
      expect(timeOverlap && columnOverlap, `${a.key} and ${b.key} overlap on screen`).toBe(false);
    }
  }
}

describe('segmentForDate', () => {
  it('splits an overnight item into per-day segments', () => {
    const item = occurrence('late', '23:00', 120);
    expect(segmentForDate(item, TUE)).toEqual({ start: 1380, duration: 60 });
    expect(segmentForDate(item, WED)).toEqual({ start: 0, duration: 60 });
    expect(segmentForDate(item, '2026-08-27')).toBeNull();
  });

  it('returns null for all-day and zero-duration items', () => {
    expect(segmentForDate({ ...occurrence('all', '00:00', 60), isAllDay: true }, TUE)).toBeNull();
    expect(segmentForDate(occurrence('zero', '08:00', 0), TUE)).toBeNull();
  });
});

describe('layoutPlannerDay', () => {
  it('gives a lone block the full width', () => {
    const layout = layoutPlannerDay([occurrence('a', '08:00', 60)], TUE, VERTICAL);
    expect(layout.get('a')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
  });

  it('packs 08-09 / 08:30-10 / 09:30-11 into two lanes with the outer blocks sharing a lane', () => {
    const items = [occurrence('a', '08:00', 60), occurrence('b', '08:30', 90), occurrence('c', '09:30', 90)];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(layout.get('a')).toEqual({ lane: 0, laneSpan: 1, laneCount: 2 });
    expect(layout.get('b')).toEqual({ lane: 1, laneSpan: 1, laneCount: 2 });
    expect(layout.get('c')).toEqual({ lane: 0, laneSpan: 1, laneCount: 2 });
    expectNoVisualOverlap(items, TUE, layout, VERTICAL);
  });

  it('expands a block right across lanes that are free for its whole extent', () => {
    const items = [
      occurrence('a', '08:00', 240), occurrence('b', '08:00', 60), occurrence('c', '08:00', 60),
      occurrence('d', '10:00', 60), occurrence('e', '11:30', 60),
    ];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(layout.get('a')).toEqual({ lane: 0, laneSpan: 1, laneCount: 3 });
    expect(layout.get('b')).toEqual({ lane: 1, laneSpan: 1, laneCount: 3 });
    expect(layout.get('c')).toEqual({ lane: 2, laneSpan: 1, laneCount: 3 });
    expect(layout.get('d')).toEqual({ lane: 1, laneSpan: 2, laneCount: 3 });
    expect(layout.get('e')).toEqual({ lane: 1, laneSpan: 2, laneCount: 3 });
    expectNoVisualOverlap(items, TUE, layout, VERTICAL);
  });

  it('stops expanding at the first lane that is busy during the block', () => {
    const items = [
      occurrence('a', '08:00', 120), occurrence('b', '08:00', 60), occurrence('c', '08:00', 30),
      occurrence('d', '09:00', 60), occurrence('e', '09:30', 30),
    ];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(layout.get('d')).toEqual({ lane: 1, laneSpan: 1, laneCount: 3 });
    expect(layout.get('e')).toEqual({ lane: 2, laneSpan: 1, laneCount: 3 });
    expectNoVisualOverlap(items, TUE, layout, VERTICAL);
  });

  it('keeps a block that overlaps nothing at full width beside a busy cluster', () => {
    const items = [occurrence('a', '08:00', 120), occurrence('b', '08:00', 60), occurrence('c', '10:00', 60)];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(layout.get('a')?.laneCount).toBe(2);
    expect(layout.get('c')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
  });

  it('treats touching blocks as not overlapping', () => {
    const layout = layoutPlannerDay([occurrence('a', '08:00', 60), occurrence('b', '09:00', 60)], TUE, VERTICAL);
    expect(layout.get('a')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
    expect(layout.get('b')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
  });

  it('orders equal starts longer first, then by occurrence key', () => {
    const items = [occurrence('z-short', '08:00', 30), occurrence('m-long', '08:00', 90), occurrence('b-long', '08:00', 90)];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(layout.get('b-long')?.lane).toBe(0);
    expect(layout.get('m-long')?.lane).toBe(1);
    expect(layout.get('z-short')?.lane).toBe(2);
  });

  it('is independent of input order', () => {
    const items = [occurrence('a', '08:00', 60), occurrence('b', '08:30', 90), occurrence('c', '09:30', 90), occurrence('d', '08:00', 60)];
    const forward = layoutPlannerDay(items, TUE, VERTICAL);
    const reversed = layoutPlannerDay([...items].reverse(), TUE, VERTICAL);
    expect([...reversed.entries()].sort()).toEqual([...forward.entries()].sort());
  });

  it('packs four or more simultaneous blocks into separate lanes', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((key) => occurrence(key, '08:00', 60));
    items.push(occurrence('f', '09:00', 60));
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(['a', 'b', 'c', 'd', 'e'].map((key) => layout.get(key))).toEqual(
      [0, 1, 2, 3, 4].map((lane) => ({ lane, laneSpan: 1, laneCount: 5 })),
    );
    expect(layout.get('f')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
    expectNoVisualOverlap(items, TUE, layout, VERTICAL);
  });

  it.each([40, 64, 128])('never draws a 5-minute block over the 60-minute block after it at %ipx per hour', (hourHeight) => {
    for (const minBlockPx of [28, 34]) {
      const options = { hourHeight, minBlockPx };
      const items = [occurrence('short', '08:00', 5), occurrence('long', '08:05', 60)];
      const layout = layoutPlannerDay(items, TUE, options);
      expect(layout.get('short')?.lane).not.toBe(layout.get('long')?.lane);
      expectNoVisualOverlap(items, TUE, layout, options);
    }
  });

  it('uses the zoom to decide whether a short block reaches the next one', () => {
    const items = [occurrence('short', '08:00', 5), occurrence('next', '08:15', 60)];
    // 28px is 26.25 minutes at 64px/hour (reaches 08:15) but 13.125 minutes at 128px/hour (does not).
    expect(layoutPlannerDay(items, TUE, { hourHeight: 64, minBlockPx: 28 }).get('next')).toEqual({ lane: 1, laneSpan: 1, laneCount: 2 });
    expect(layoutPlannerDay(items, TUE, { hourHeight: 128, minBlockPx: 28 }).get('next')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
  });

  it('packs the after-midnight part of an overnight item with the next day', () => {
    const overnight = occurrence('overnight', '23:00', 120, TUE);
    const tuesdayLate = occurrence('tue-late', '23:30', 30, TUE);
    const wednesdayEarly = occurrence('wed-early', '00:30', 60, WED);
    const wednesdayMorning = occurrence('wed-morning', '09:00', 60, WED);
    const items = [overnight, tuesdayLate, wednesdayEarly, wednesdayMorning];

    const wednesday = layoutPlannerDay(items, WED, VERTICAL);
    expect(wednesday.get('overnight')).toEqual({ lane: 0, laneSpan: 1, laneCount: 2 });
    expect(wednesday.get('wed-early')).toEqual({ lane: 1, laneSpan: 1, laneCount: 2 });
    expect(wednesday.get('wed-morning')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
    expect(wednesday.has('tue-late')).toBe(false);
    expectNoVisualOverlap(items, WED, wednesday, VERTICAL);

    const tuesday = layoutPlannerDay(items, TUE, VERTICAL);
    expect(tuesday.get('overnight')).toEqual({ lane: 0, laneSpan: 1, laneCount: 2 });
    expect(tuesday.get('tue-late')).toEqual({ lane: 1, laneSpan: 1, laneCount: 2 });
    expect(tuesday.has('wed-early')).toBe(false);
  });

  it('skips all-day and zero-duration items', () => {
    const allDay = { ...occurrence('all-day', '00:00', 60), isAllDay: true, startTime: null, durationMinutes: null };
    const layout = layoutPlannerDay([allDay, occurrence('zero', '08:00', 0), occurrence('a', '08:00', 60)], TUE, VERTICAL);
    expect(layout.has('all-day')).toBe(false);
    expect(layout.has('zero')).toBe(false);
    expect(layout.get('a')).toEqual({ lane: 0, laneSpan: 1, laneCount: 1 });
  });

  it('lays out tasks, habits and notes side by side like events', () => {
    const items = [occurrence('task', '08:00', 60, TUE, 'task'), occurrence('habit', '08:15', 30, TUE, 'habit'), occurrence('note', '08:20', 15, TUE, 'note')];
    const layout = layoutPlannerDay(items, TUE, VERTICAL);
    expect(new Set(items.map((item) => layout.get(item.occurrenceKey)?.lane)).size).toBe(3);
    expectNoVisualOverlap(items, TUE, layout, VERTICAL);
  });
});
