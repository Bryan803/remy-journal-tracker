import { describe, expect, it } from 'vitest';
import { addCalendarDays, addCalendarMonths, assertResultDateEditable, localDayIntervalUtc, startOfCalendarWeek } from '@/lib/calendar-date';

describe('date-detail date keys', () => {
  it('navigates adjacent dates across month and year boundaries', () => {
    expect(addCalendarDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('steps months without drifting into an adjacent month', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addCalendarMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addCalendarMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('aligns week navigation to Monday', () => {
    expect(startOfCalendarWeek('2026-08-02')).toBe('2026-07-27');
    expect(startOfCalendarWeek('2026-08-03')).toBe('2026-08-03');
  });

  it('uses a half-open local-day UTC interval ahead of UTC', () => {
    expect(localDayIntervalUtc('2026-08-03', 'Asia/Bangkok')).toEqual({ start: '2026-08-02T17:00:00.000Z', end: '2026-08-03T17:00:00.000Z' });
  });

  it('uses a half-open local-day UTC interval behind UTC and during DST', () => {
    expect(localDayIntervalUtc('2026-08-03', 'America/Los_Angeles')).toEqual({ start: '2026-08-03T07:00:00.000Z', end: '2026-08-04T07:00:00.000Z' });
    expect(localDayIntervalUtc('2026-03-08', 'America/New_York')).toEqual({ start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z' });
  });

  it('allows result editing for today and the past but rejects future plans', () => {
    expect(() => assertResultDateEditable('2026-08-24', '2026-08-25')).not.toThrow();
    expect(() => assertResultDateEditable('2026-08-25', '2026-08-25')).not.toThrow();
    expect(() => assertResultDateEditable('2026-08-26', '2026-08-25')).toThrow('Future dates are planning-only.');
  });
});
