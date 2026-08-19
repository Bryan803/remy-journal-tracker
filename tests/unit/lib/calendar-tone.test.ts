import { describe, expect, it } from 'vitest';
import { getCalendarTone } from '@/lib/calendar-tone';

describe('calendar percentage tone', () => {
  it('uses low below a custom threshold and yellow exactly at it', () => {
    expect(getCalendarTone(0, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'low', tone: null });
    expect(getCalendarTone(69, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'low', tone: null });
    expect(getCalendarTone(70, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'progress', tone: 0 });
  });

  it('interpolates and clamps between threshold and complete', () => {
    expect(getCalendarTone(85, { isFuture: false, failureThreshold: 70 }).tone).toBeCloseTo(0.5);
    expect(getCalendarTone(100, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'complete', tone: 1 });
    expect(getCalendarTone(130, { isFuture: false, failureThreshold: 70 }).tone).toBe(1);
  });

  it('keeps today yellow below threshold and future/rest neutral', () => {
    expect(getCalendarTone(20, { isFuture: false, isToday: true, failureThreshold: 70 })).toEqual({ status: 'progress', tone: 0 });
    expect(getCalendarTone(null, { isFuture: false })).toEqual({ status: 'rest', tone: null });
    expect(getCalendarTone(100, { isFuture: true })).toEqual({ status: 'future', tone: null });
  });
});
