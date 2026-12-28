import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCalendarSession } from '@/components/calendar/useCalendarSession';
import type { CalendarRangeData } from '@/lib/calendar-range';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
afterEach(() => vi.unstubAllGlobals());
const initial: CalendarRangeData = { startDateKey: '2026-11-01', endDateKey: '2026-11-30', timeZone: 'UTC', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} };

it('refreshes over HTTP and deduplicates pending reads', async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(() => new Promise<Response>((resolve) => { finish = resolve; }));
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useCalendarSession(initial, '2026-11-15'));
  const cache = result.current.cache;
  cache.sync(initial, 1);
  const pending = cache.load(initial.startDateKey, initial.endDateKey);
  expect(cache.load(initial.startDateKey, initial.endDateKey)).toBe(pending);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/calendar/range?start=2026-11-01&end=2026-11-30');
  finish(Response.json(initial));
  await expect(pending).resolves.toEqual(initial);
  expect(cache.find(initial.startDateKey, initial.endDateKey)).toEqual(initial);
});

it('rejects failed loads for the calendar error state and allows retry', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({}, { status: 401 })).mockResolvedValue(Response.json(initial)));
  const { result } = renderHook(() => useCalendarSession(initial, '2026-11-15'));
  result.current.cache.sync(initial, 1);
  await expect(result.current.cache.load(initial.startDateKey, initial.endDateKey)).rejects.toThrow();
  await expect(result.current.cache.load(initial.startDateKey, initial.endDateKey)).resolves.toEqual(initial);
});
