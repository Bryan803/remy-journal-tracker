import { describe, expect, it } from 'vitest';
import { getCalendarStatusLabel, getCalendarTone } from '@/lib/calendar-tone';

describe('calendar percentage tone', () => {
  it('uses low below a custom threshold and yellow exactly at it', () => {
    expect(getCalendarTone(0, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'low', tone: null });
    expect(getCalendarTone(69, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'low', tone: null });
    expect(getCalendarTone(70, { isFuture: false, failureThreshold: 70 })).toEqual({ status: 'progress', tone: 0 });
  });

  it('keeps a 100% threshold: anything less is low, except today', () => {
    expect(getCalendarTone(99, { isFuture: false, failureThreshold: 100 })).toEqual({ status: 'low', tone: null });
    expect(getCalendarTone(99, { isFuture: false, isToday: true, failureThreshold: 100 })).toEqual({ status: 'progress', tone: 0 });
    expect(getCalendarTone(100, { isFuture: false, failureThreshold: 100 })).toEqual({ status: 'complete', tone: 1 });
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

describe('break days', () => {
  it('break day → break status before low, progress and future', () => {
    expect(getCalendarTone(0, { isFuture: false, isBreak: true, failureThreshold: 70 })).toEqual({ status: 'break', tone: null });
    expect(getCalendarTone(null, { isFuture: true, isBreak: true })).toEqual({ status: 'break', tone: null });
    expect(getCalendarStatusLabel('break', 65)).toBe('On break');
  });
});
