import { describe, expect, it } from 'vitest';
import { addCalendarDays, localDayIntervalUtc } from '@/lib/calendar-date';

describe('date-detail date keys', () => {
  it('navigates adjacent dates across month and year boundaries', () => {
    expect(addCalendarDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('uses a half-open local-day UTC interval ahead of UTC', () => {
    expect(localDayIntervalUtc('2026-08-03', 'Asia/Bangkok')).toEqual({ start: '2026-08-02T17:00:00.000Z', end: '2026-08-03T17:00:00.000Z' });
  });

  it('uses a half-open local-day UTC interval behind UTC and during DST', () => {
    expect(localDayIntervalUtc('2026-08-03', 'America/Los_Angeles')).toEqual({ start: '2026-08-03T07:00:00.000Z', end: '2026-08-04T07:00:00.000Z' });
    expect(localDayIntervalUtc('2026-03-08', 'America/New_York')).toEqual({ start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z' });
  });
});
