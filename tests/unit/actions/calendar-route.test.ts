import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ claims: vi.fn(), load: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims } }) }));
vi.mock('@/lib/calendar-loader', () => ({ loadCalendarRangeForUser: mocks.load }));
import { GET } from '@/app/api/calendar/range/route';
beforeEach(() => {
  vi.clearAllMocks();
  mocks.claims.mockResolvedValue({ data: { claims: { sub: 'owner' } } });
  mocks.load.mockResolvedValue({ habits: [] });
});
const request = () => new Request('http://localhost/api/calendar/range?start=2026-11-01&end=2026-11-30&includePrivate=true');
it('uses the shared authenticated privacy-filtered loader without client overrides', async () => {
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(mocks.load).toHaveBeenCalledWith({ supabase: expect.anything(), userId: 'owner', startDateKey: '2026-11-01', endDateKey: '2026-11-30' });
});
it('rejects signed-out requests without loading or caching', async () => {
  mocks.claims.mockResolvedValue({ data: null });
  const response = await GET(request());
  expect(response.status).toBe(401);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(mocks.load).not.toHaveBeenCalled();
});
it('returns failed loads instead of a successful empty calendar', async () => {
  mocks.load.mockRejectedValue(new Error('Read failed'));
  const response = await GET(request());
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: 'Could not load calendar.' });
});
