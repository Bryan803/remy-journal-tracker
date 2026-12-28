import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  claims: vi.fn(), profile: vi.fn(), privacy: vi.fn(), load: vi.fn(), preferences: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  client: { from: () => { throw new Error('the page must not query directly'); } },
}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/lib/auth/current', () => ({ getCurrentUserClaims: mocks.claims, getCurrentProfile: mocks.profile, loadPlannerPreferencesForUser: mocks.preferences }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => mocks.client }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: mocks.privacy }));
vi.mock('@/lib/planner/load-week', () => ({ loadPlannerWeekForUser: mocks.load }));
vi.mock('@/components/planner/PlannerWorkspace', () => ({ PlannerWorkspace: () => null }));

import PlannerPage from '@/app/planner/page';
import type { PlannerWeekData } from '@/types/planner';

const week: PlannerWeekData = {
  startDateKey: '2026-11-30', endDateKey: '2026-12-06', selectedDateKey: '2026-11-30', timeZone: 'Asia/Jakarta',
  calendars: [], externalConnections: [], externalCalendars: [], events: [], eventExceptions: [],
  blocks: [], blockExceptions: [], occurrences: [], openTasks: [], dueHabits: [], blockHabits: [], noteReminders: [],
  journalExists: false, dayLog: null, dayLogTemplate: null, logTemplates: [], privateLogNotice: true,
  habitCompletions: {}, blockTaskStatus: {}, breakDays: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00.000Z'));
  mocks.profile.mockResolvedValue({ data: { timezone: 'Asia/Jakarta', calendar_failure_threshold: 65 }, error: null });
  mocks.privacy.mockResolvedValue(false);
  mocks.load.mockResolvedValue(week);
  mocks.preferences.mockResolvedValue({ data: { workStart: '08:30', workEnd: '18:00', autoResolve: false }, error: null });
});

describe('Planner page loading', () => {
  it('loads the week once for the verified subject with the profile time zone and privacy state', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    await PlannerPage({ searchParams: Promise.resolve({ date: '2026-12-02' }) });
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledWith({ supabase: mocks.client, userId: 'verified-owner', timeZone: 'Asia/Jakarta', includePrivate: false }, '2026-11-30', '2026-12-02');
  });

  it('passes an unlocked privacy state through and defaults the date to today in the profile zone', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    mocks.privacy.mockResolvedValue(true);
    await PlannerPage({ searchParams: Promise.resolve({}) });
    expect(mocks.load).toHaveBeenCalledWith(expect.objectContaining({ includePrivate: true }), '2026-11-30', '2026-11-30');
  });

  it('passes the user\'s working hours to the workspace for free-slot search', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    const page = await PlannerPage({ searchParams: Promise.resolve({}) }) as { props: Record<string, unknown> };
    expect(mocks.preferences).toHaveBeenCalledWith(mocks.client, 'verified-owner');
    expect(page.props.workingHours).toEqual({ start: '08:30', end: '18:00' });
  });

  it('passes the auto-resolve setting to the workspace', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    mocks.preferences.mockResolvedValue({ data: { workStart: '07:00', workEnd: '22:00', autoResolve: true }, error: null });
    const page = await PlannerPage({ searchParams: Promise.resolve({}) }) as { props: Record<string, unknown> };
    expect(page.props.autoResolve).toBe(true);
  });

  it('redirects to login without loading anything when there is no verified subject', async () => {
    mocks.claims.mockResolvedValue({ data: null, error: new Error('expired') });
    await expect(PlannerPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('redirect:/login');
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.preferences).not.toHaveBeenCalled();
  });
});
