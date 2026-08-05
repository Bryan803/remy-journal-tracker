import { describe, expect, it } from 'vitest';
import { resolveStatisticsFilters, validateStatisticsScope } from '@/lib/stats/filters';

describe('statistics URL filters', () => {
  it('uses profile-local preset date keys', () => {
    expect(resolveStatisticsFilters({ range: '7' }, '2026-08-05').range).toEqual({ preset: '7', startDateKey: '2026-07-30', endDateKey: '2026-08-05' });
  });

  it('accepts bounded custom ranges and rejects malformed or oversized input', () => {
    expect(resolveStatisticsFilters({ range: 'custom', start: '2026-07-01', end: '2026-08-05' }, '2026-08-05').range).toEqual({ preset: 'custom', startDateKey: '2026-07-01', endDateKey: '2026-08-05' });
    expect(resolveStatisticsFilters({ range: 'custom', start: '2026-08-05', end: '2026-07-01' }, '2026-08-05').range).toEqual({ preset: 'custom', startDateKey: '2026-07-07', endDateKey: '2026-08-05' });
  });

  it('keeps only scopes that exist in the visible query result', () => {
    expect(validateStatisticsScope({ kind: 'habit', id: 'visible' }, new Set(['visible']), new Set())).toEqual({ kind: 'habit', id: 'visible' });
    expect(validateStatisticsScope({ kind: 'habit', id: 'private' }, new Set(['visible']), new Set())).toEqual({ kind: 'all' });
    expect(validateStatisticsScope({ kind: 'category', id: 'wellbeing' }, new Set(), new Set(['wellbeing']))).toEqual({ kind: 'category', id: 'wellbeing' });
  });
});
