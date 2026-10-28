import { describe, it, expect } from 'vitest';
import { completionsByHour } from '@/lib/stats/by-hour';

describe('completionsByHour', () => {
  it('returns a zeroed 24-element array for no completions', () => {
    const hours = completionsByHour([], 'UTC');
    expect(hours).toHaveLength(24);
    expect(hours.every((count) => count === 0)).toBe(true);
  });

  it('counts completed entries into their local hour', () => {
    const hours = completionsByHour(
      [
        { completed: true, completed_at: '2026-10-27T06:30:00Z' },
        { completed: true, completed_at: '2026-10-27T06:59:59Z' },
        { completed: true, completed_at: '2026-10-27T21:15:00Z' },
      ],
      'UTC',
    );
    expect(hours[6]).toBe(2);
    expect(hours[21]).toBe(1);
    expect(hours.reduce((sum, count) => sum + count, 0)).toBe(3);
  });

  it('ignores incomplete entries and missing or invalid timestamps', () => {
    const hours = completionsByHour(
      [
        { completed: false, completed_at: '2026-10-27T06:30:00Z' },
        { completed: true, completed_at: null },
        { completed: true },
        { completed: true, completed_at: 'not-a-timestamp' },
      ],
      'UTC',
    );
    expect(hours.reduce((sum, count) => sum + count, 0)).toBe(0);
  });

  it('normalises midnight to hour 0', () => {
    const hours = completionsByHour([{ completed: true, completed_at: '2026-10-27T00:10:00Z' }], 'UTC');
    expect(hours[0]).toBe(1);
    expect(hours[24 % 24]).toBe(1);
  });

  it('shifts a UTC timestamp into a non-DST zone (fixed offset)', () => {
    // 14:30 UTC in Asia/Bangkok (UTC+7, no DST) is 21:30 local.
    const hours = completionsByHour([{ completed: true, completed_at: '2026-01-15T14:30:00Z' }], 'Asia/Bangkok');
    expect(hours[21]).toBe(1);
  });

  it('respects DST offsets for the same instant across the year', () => {
    // America/New_York is UTC-5 in January (EST) and UTC-4 in July (EDT).
    const winter = completionsByHour([{ completed: true, completed_at: '2026-01-15T12:00:00Z' }], 'America/New_York');
    expect(winter[7]).toBe(1); // 12:00 UTC - 5h = 07:00 EST

    const summer = completionsByHour([{ completed: true, completed_at: '2026-07-15T12:00:00Z' }], 'America/New_York');
    expect(summer[8]).toBe(1); // 12:00 UTC - 4h = 08:00 EDT
  });

  it('converts the same instant to different hours in two zones', () => {
    const instant = '2026-06-01T23:00:00Z';
    const tokyo = completionsByHour([{ completed: true, completed_at: instant }], 'Asia/Tokyo'); // UTC+9
    const la = completionsByHour([{ completed: true, completed_at: instant }], 'America/Los_Angeles'); // UTC-7 (PDT)
    expect(tokyo[8]).toBe(1); // 23:00 + 9h = 08:00 next day
    expect(la[16]).toBe(1); // 23:00 - 7h = 16:00
  });
});
