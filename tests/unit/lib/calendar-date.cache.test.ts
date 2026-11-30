import { describe, expect, it } from 'vitest';
import { assertDateKey, dateKeyFromTimestamp, formatCalendarDateKey, localDayStartUtc } from '@/lib/calendar-date';

function referenceDateKey(timestamp: string, timeZone: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid timestamp: ${timestamp}`);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  const dateKey = `${part('year')}-${part('month')}-${part('day')}`;
  assertDateKey(dateKey);
  return dateKey;
}

const zones = ['UTC', 'Asia/Bangkok', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Australia/Lord_Howe', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'];
const timestamps = [
  '2026-08-01T00:00:00Z', '2026-08-01T23:59:59.999Z', '2026-01-01T00:00:00+14:00', '2026-12-31T23:30:00-11:00',
  // New York DST start (2026-03-08 07:00Z) and end (2026-11-01 06:00Z), London (2026-03-29 01:00Z / 2026-10-25 01:00Z).
  '2026-03-08T06:59:59Z', '2026-03-08T07:00:00Z', '2026-11-01T05:59:59Z', '2026-11-01T06:00:00Z', '2026-11-01T04:30:00Z',
  '2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z',
  '2026-04-04T15:00:00Z', '2026-04-04T15:30:00Z',
];

describe('dateKeyFromTimestamp caching', () => {
  it('matches the uncached conversion across time zones and DST boundaries, on first and repeated calls', () => {
    for (let round = 0; round < 3; round += 1) {
      for (const timeZone of zones) {
        for (const timestamp of timestamps) expect(dateKeyFromTimestamp(timestamp, timeZone), `${timestamp} ${timeZone}`).toBe(referenceDateKey(timestamp, timeZone));
      }
    }
  });

  it('keeps per-zone results separate for the same instant', () => {
    expect(dateKeyFromTimestamp('2026-08-01T20:00:00Z', 'UTC')).toBe('2026-08-01');
    expect(dateKeyFromTimestamp('2026-08-01T20:00:00Z', 'Asia/Bangkok')).toBe('2026-08-02');
    expect(dateKeyFromTimestamp('2026-08-01T20:00:00Z', 'UTC')).toBe('2026-08-01');
  });

  it('treats different spellings of one instant identically', () => {
    expect(dateKeyFromTimestamp('2026-08-01T20:00:00+00:00', 'Asia/Bangkok')).toBe(dateKeyFromTimestamp('2026-08-01T20:00:00.000Z', 'Asia/Bangkok'));
  });

  it('throws the same errors on every call for invalid input', () => {
    for (let round = 0; round < 2; round += 1) {
      expect(() => dateKeyFromTimestamp('not a date', 'UTC')).toThrow('Invalid timestamp: not a date');
      expect(() => dateKeyFromTimestamp('2026-08-01T00:00:00Z', 'Not/AZone')).toThrow(RangeError);
    }
  });

  it('builds at most one formatter per time zone and reuses results for repeated timestamps', () => {
    const Original = Intl.DateTimeFormat;
    let constructed = 0;
    Intl.DateTimeFormat = new Proxy(Original, { construct(target, args) { constructed += 1; return Reflect.construct(target, args); } });
    try {
      for (let index = 0; index < 500; index += 1) {
        dateKeyFromTimestamp('2026-05-05T10:00:00Z', 'America/Sao_Paulo');
        dateKeyFromTimestamp(`2026-05-${String((index % 28) + 1).padStart(2, '0')}T10:00:00Z`, 'America/Sao_Paulo');
      }
    } finally {
      Intl.DateTimeFormat = Original;
    }
    expect(constructed).toBeLessThanOrEqual(1);
  });

  it('stays correct after the result cache overflows', () => {
    const start = Date.parse('2020-01-01T00:00:00Z');
    for (let index = 0; index < 12_000; index += 1) {
      const timestamp = new Date(start + index * 3_600_000).toISOString();
      if (index % 997 === 0) expect(dateKeyFromTimestamp(timestamp, 'Asia/Bangkok')).toBe(referenceDateKey(timestamp, 'Asia/Bangkok'));
      else dateKeyFromTimestamp(timestamp, 'Asia/Bangkok');
    }
    expect(dateKeyFromTimestamp('2020-01-01T18:00:00Z', 'Asia/Bangkok')).toBe('2020-01-02');
  });
});

describe('other cached formatters', () => {
  it('formatCalendarDateKey matches a fresh formatter for different options and locales', () => {
    const cases: [Intl.DateTimeFormatOptions, string | undefined][] = [
      [{ weekday: 'long', day: 'numeric', month: 'long' }, undefined],
      [{ month: 'long', year: 'numeric' }, undefined],
      [{ weekday: 'short', day: 'numeric', month: 'short' }, 'en-US'],
      [{ day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }, undefined],
    ];
    for (let round = 0; round < 2; round += 1) {
      for (const [options, locale] of cases) {
        const expected = new Intl.DateTimeFormat(locale ?? 'en-GB', { timeZone: 'UTC', ...options }).format(new Date('2026-03-08T00:00:00.000Z'));
        expect(formatCalendarDateKey('2026-03-08', options, locale)).toBe(expected);
      }
    }
  });

  it('localDayStartUtc still resolves DST midnights on repeated calls', () => {
    for (let round = 0; round < 2; round += 1) {
      expect(localDayStartUtc('2026-03-08', 'America/New_York')).toBe('2026-03-08T05:00:00.000Z');
      expect(localDayStartUtc('2026-03-09', 'America/New_York')).toBe('2026-03-09T04:00:00.000Z');
      expect(localDayStartUtc('2026-11-01', 'America/New_York')).toBe('2026-11-01T04:00:00.000Z');
      expect(localDayStartUtc('2026-11-02', 'America/New_York')).toBe('2026-11-02T05:00:00.000Z');
    }
    expect(() => localDayStartUtc('2026-03-08', 'Not/AZone')).toThrow(RangeError);
  });
});
