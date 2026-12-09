import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlannerOccurrence } from '@/types/planner';

const mocks = vi.hoisted(() => ({ claims: vi.fn(), load: vi.fn(), privacy: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims }, from: vi.fn() }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: mocks.privacy }));
vi.mock('@/lib/auth/current', () => ({ loadProfileForUser: async () => ({ data: { timezone: 'Asia/Jakarta' }, error: null }) }));
vi.mock('@/lib/planner/load-week', () => ({ loadPlannerWeekForUser: mocks.load, assertPlannerWeek: vi.fn(), loadUpcomingPlannerReminderCuesForUser: vi.fn() }));

import { loadPlannerDayOccurrences } from '@/actions/planner';

const item = (key: string, dateKey: string, endDateKey = dateKey): PlannerOccurrence => ({
  id: key, occurrenceKey: key, kind: 'event', sourceId: key, title: key, dateKey, endDateKey, isAllDay: false,
  startTime: '09:00', durationMinutes: 60, colorToken: 'sage', calendarId: null, reminderOffsets: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.privacy.mockResolvedValue(true);
  mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
});

describe('loadPlannerDayOccurrences', () => {
  it('loads the week holding the day for the verified owner and returns only items on that day', async () => {
    mocks.load.mockResolvedValue({ occurrences: [item('mon', '2026-12-14'), item('tue', '2026-12-15'), item('overnight', '2026-12-13', '2026-12-14')] });
    const result = await loadPlannerDayOccurrences('2026-12-14');
    expect(result.error).toBeNull();
    expect(mocks.load).toHaveBeenCalledWith(expect.objectContaining({ userId: 'verified-owner', timeZone: 'Asia/Jakarta', includePrivate: true }), '2026-12-14', '2026-12-14');
    expect(result.data?.map((entry) => entry.occurrenceKey)).toEqual(['mon', 'overnight']);
  });

  it('rejects an invalid date and an unauthenticated caller without loading', async () => {
    expect((await loadPlannerDayOccurrences('nope')).error).toBeTruthy();
    mocks.claims.mockResolvedValue({ data: null, error: new Error('expired') });
    expect((await loadPlannerDayOccurrences('2026-12-14')).error).toMatch(/Unauthorized/);
    expect(mocks.load).not.toHaveBeenCalled();
  });
});
