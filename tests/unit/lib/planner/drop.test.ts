import { describe, expect, it } from 'vitest';
import { dropTimeFromPointer, snapDeltaMinutes, snapMinutesFromOffset, PLANNER_HOUR_HEIGHT } from '@/lib/planner/drop';

describe('planner drop maths', () => {
  it('snaps a pixel offset to the nearest lower 15-minute mark', () => {
    // One hour = HOUR_HEIGHT px; 96px = 1.5h = 90min.
    expect(snapMinutesFromOffset(PLANNER_HOUR_HEIGHT * 1.5)).toBe(90);
    // 70px ≈ 65.6min → floor to 60.
    expect(snapMinutesFromOffset(70)).toBe(60);
    // Clamps at the bottom and top of the day.
    expect(snapMinutesFromOffset(-40)).toBe(0);
    expect(snapMinutesFromOffset(PLANNER_HOUR_HEIGHT * 30)).toBe(1425);
  });

  it('resolves a vertical drop from the Y axis relative to the grid top', () => {
    const result = dropTimeFromPointer({ clientX: 999, clientY: 200 + PLANNER_HOUR_HEIGHT * 9 }, { top: 200, left: 50 }, 'vertical');
    expect(result.startTime).toBe('09:00');
    expect(result.minutes).toBe(540);
  });

  it('resolves a horizontal drop from the X axis relative to the grid left', () => {
    const result = dropTimeFromPointer({ clientX: 50 + PLANNER_HOUR_HEIGHT * 13, clientY: 999 }, { top: 200, left: 50 }, 'horizontal');
    expect(result.startTime).toBe('13:00');
    expect(result.minutes).toBe(780);
  });

  it('snaps a drag delta to whole 15-minute steps (rounding to nearest)', () => {
    expect(snapDeltaMinutes(PLANNER_HOUR_HEIGHT)).toBe(60);
    expect(snapDeltaMinutes(-PLANNER_HOUR_HEIGHT / 4)).toBe(-15);
    expect(snapDeltaMinutes(10)).toBe(15); // ~9.4min rounds to 15
  });
});
