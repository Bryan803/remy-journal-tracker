import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { daysLate, firstMissedDateKey, formatLateBody } from '@/lib/lateness';

describe('daysLate', () => {
  it('is 0 on the same day', () => {
    expect(daysLate('2026-08-25', '2026-08-25')).toBe(0);
  });

  it('counts whole days across a month boundary', () => {
    expect(daysLate('2026-08-30', '2026-09-02')).toBe(3);
  });

  it('is 0 for a future occurrence', () => {
    expect(daysLate('2026-08-30', '2026-08-25')).toBe(0);
  });
});

describe('formatLateBody', () => {
  it('uses the singular for one day', () => {
    expect(formatLateBody(1)).toBe('Late 1 day');
  });

  it('uses the plural otherwise', () => {
    expect(formatLateBody(3)).toBe('Late 3 days');
  });
});

describe('firstMissedDateKey', () => {
  const today = '2026-03-10';
  const daily = Array.from({ length: 10 }, (_, i) => `2026-03-${String(i + 1).padStart(2, '0')}`);

  it('returns the first undone day after the last done day', () => {
    expect(firstMissedDateKey(daily, new Set(['2026-03-04']), today)).toBe('2026-03-05');
  });

  it('returns the earliest scheduled day when nothing was ever done', () => {
    expect(firstMissedDateKey(daily, new Set(), today)).toBe('2026-03-01');
  });

  it('is null when yesterday was done and today is still open', () => {
    expect(firstMissedDateKey(daily, new Set(['2026-03-09']), today)).toBeNull();
  });

  it('is null when today is done', () => {
    expect(firstMissedDateKey(daily, new Set(['2026-03-10']), today)).toBeNull();
  });

  it('walks weekly schedules by scheduled dates only', () => {
    expect(firstMissedDateKey(['2026-03-09', '2026-03-02'], new Set(), today)).toBe('2026-03-02');
  });

  it('is null when only today is scheduled and undone', () => {
    expect(firstMissedDateKey(['2026-03-10'], new Set(), today)).toBeNull();
  });

  it('ignores dates after today', () => {
    expect(firstMissedDateKey(['2026-03-09', '2026-03-11'], new Set(['2026-03-11']), today)).toBe('2026-03-09');
  });
});

describe('lateness.ts copies', () => {
  it('app and edge copies are byte-identical', () => {
    const app = readFileSync('src/lib/lateness.ts', 'utf8');
    const edge = readFileSync('supabase/functions/_shared/lateness.ts', 'utf8');
    expect(edge).toBe(app);
  });
});

describe('daysLate with break days', () => {
  it('daysLate across a 2-day break subtracts 2', () => {
    expect(daysLate('2026-08-20', '2026-08-26', new Set(['2026-08-22', '2026-08-23']))).toBe(4);
  });

  it('only subtracts break days in (from, to]', () => {
    expect(daysLate('2026-08-20', '2026-08-26', new Set(['2026-08-19', '2026-08-20', '2026-08-26', '2026-08-27']))).toBe(5);
  });

  it('never goes negative', () => {
    expect(daysLate('2026-08-25', '2026-08-26', new Set(['2026-08-26']))).toBe(0);
  });
});
