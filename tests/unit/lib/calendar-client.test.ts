import { afterEach, expect, it, vi } from 'vitest';
import { loadCalendarRange } from '@/lib/calendar-client';

afterEach(() => vi.unstubAllGlobals());
it('uses an uncached GET independent of the server action write queue', async () => {
  const data = { startDateKey: '2026-11-01', endDateKey: '2026-11-30' };
  const fetcher = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal('fetch', fetcher);
  expect(await loadCalendarRange(data.startDateKey, data.endDateKey)).toEqual(data);
  expect(fetcher).toHaveBeenCalledWith('/api/calendar/range?start=2026-11-01&end=2026-11-30', { cache: 'no-store', credentials: 'same-origin' });
});
it.each([401, 500])('rejects a failed HTTP %s range load', async (status) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Could not load calendar.' }, { status })));
  await expect(loadCalendarRange('2026-11-01', '2026-11-30')).rejects.toThrow('Could not load calendar.');
});
