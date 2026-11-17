import { describe, expect, it } from 'vitest';
import { calculateListTaskStats } from '@/lib/stats/list-tasks';

const range = { startDateKey: '2026-11-10', endDateKey: '2026-11-17' };
const previous = { startDateKey: '2026-11-02', endDateKey: '2026-11-09' };
const base = { linked: [], range, previous, timeZone: 'Asia/Jakarta' };

describe('calculateListTaskStats', () => {
  it('counts completions on the profile-time-zone date', () => {
    const stats = calculateListTaskStats({ ...base, tasks: [{ id: 'a', completed_at: '2026-11-16T18:30:00Z' }] });
    expect(stats.completed).toBe(1);
    const outside = calculateListTaskStats({ ...base, range: { startDateKey: '2026-11-10', endDateKey: '2026-11-16' }, tasks: [{ id: 'a', completed_at: '2026-11-16T18:30:00Z' }] });
    expect(outside.completed).toBe(0);
  });

  it('includes both range edges', () => {
    const stats = calculateListTaskStats({ ...base, timeZone: 'UTC', tasks: [
      { id: 'a', completed_at: '2026-11-10T00:00:00Z' },
      { id: 'b', completed_at: '2026-11-17T23:59:59Z' },
      { id: 'c', completed_at: '2026-11-18T00:00:00Z' },
    ] });
    expect(stats.completed).toBe(2);
  });

  it('counts a task present in both inputs once', () => {
    const stats = calculateListTaskStats({ ...base, timeZone: 'UTC',
      tasks: [{ id: 'a', completed_at: '2026-11-12T10:00:00Z' }],
      linked: [{ taskId: 'a', completedOn: '2026-11-12' }, { taskId: 'b', completedOn: '2026-11-13' }] });
    expect(stats.completed).toBe(2);
  });

  it('excludes null completions', () => {
    const stats = calculateListTaskStats({ ...base, tasks: [{ id: 'a', completed_at: null }], linked: [{ taskId: 'b', completedOn: null }] });
    expect(stats.completed).toBe(0);
  });

  it('counts the previous period', () => {
    const stats = calculateListTaskStats({ ...base, timeZone: 'UTC', tasks: [
      { id: 'a', completed_at: '2026-11-02T01:00:00Z' }, { id: 'b', completed_at: '2026-11-09T23:00:00Z' }, { id: 'c', completed_at: '2026-11-12T00:00:00Z' },
    ] });
    expect(stats.previousCompleted).toBe(2);
    expect(stats.completed).toBe(1);
  });

  it('returns null previous when there is no previous period', () => {
    expect(calculateListTaskStats({ ...base, previous: null, tasks: [] }).previousCompleted).toBeNull();
  });
});
