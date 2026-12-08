import { describe, expect, it } from 'vitest';
import { dropTimeFromPointer, snapDeltaMinutes, snapMinutesFromOffset, snapStartMinutes } from '@/lib/planner/drop';
import { PLANNER_ZOOM_HOUR_HEIGHT, PLANNER_ZOOM_LEVELS, parsePlannerZoom, rescaleScrollOffset } from '@/lib/planner/zoom';

describe.each(PLANNER_ZOOM_LEVELS.map((level) => [level, PLANNER_ZOOM_HOUR_HEIGHT[level]] as const))('planner drop maths at %s zoom (%ipx/h)', (_level, hour) => {
  const perMinute = hour / 60;

  it('snaps a pixel offset down to the nearest 5-minute mark', () => {
    expect(snapMinutesFromOffset(hour * 1.5, hour)).toBe(90);
    // 7 minutes in → floors to 05; 4.9 minutes in → 00.
    expect(snapMinutesFromOffset(perMinute * 7, hour)).toBe(5);
    expect(snapMinutesFromOffset(perMinute * 4.9, hour)).toBe(0);
    expect(snapMinutesFromOffset(perMinute * 427, hour)).toBe(425);
    // Clamps at the top and bottom of the day.
    expect(snapMinutesFromOffset(-40, hour)).toBe(0);
    expect(snapMinutesFromOffset(hour * 30, hour)).toBe(1435);
  });

  it('resolves a vertical drop from the Y axis relative to the grid top', () => {
    const result = dropTimeFromPointer({ clientX: 999, clientY: 200 + perMinute * (9 * 60 + 5.5) }, { top: 200, left: 50 }, 'vertical', hour);
    expect(result).toEqual({ minutes: 545, startTime: '09:05' });
  });

  it('resolves a horizontal drop from the X axis relative to the grid left', () => {
    const result = dropTimeFromPointer({ clientX: 50 + perMinute * (13 * 60 + 35.5), clientY: 999 }, { top: 200, left: 50 }, 'horizontal', hour);
    expect(result).toEqual({ minutes: 815, startTime: '13:35' });
  });

  it('snaps a drag delta to whole 5-minute steps (rounding to nearest)', () => {
    expect(snapDeltaMinutes(hour, hour)).toBe(60);
    expect(snapDeltaMinutes(-perMinute * 5, hour)).toBe(-5);
    expect(snapDeltaMinutes(perMinute * 8, hour)).toBe(10);
    expect(snapDeltaMinutes(perMinute * 2, hour)).toBe(0);
  });
});

describe('snapStartMinutes', () => {
  it('rounds to 5-minute marks inside the day', () => {
    expect(snapStartMinutes(422)).toBe(420);
    expect(snapStartMinutes(423)).toBe(425);
    expect(snapStartMinutes(-20)).toBe(0);
    expect(snapStartMinutes(1450)).toBe(1435);
  });
});

describe('planner zoom', () => {
  it('falls back to Normal for missing or unknown stored values', () => {
    expect(parsePlannerZoom(null)).toBe('normal');
    expect(parsePlannerZoom('huge')).toBe('normal');
    expect(parsePlannerZoom('compact')).toBe('compact');
  });

  it('keeps the same time at the viewport edge when the hour height changes', () => {
    // 07:30 at the top: 7.5h × 64 = 480px → 7.5h × 128 = 960px.
    expect(rescaleScrollOffset(480, 64, 128)).toBe(960);
    expect(rescaleScrollOffset(480, 64, 40)).toBe(300);
  });
});
