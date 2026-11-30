import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as plannerActions from '@/actions/planner';
import { loadPlannerWeek, loadUpcomingPlannerReminderCues } from '@/actions/planner';
import { loadPlannerWeekForUser, loadUpcomingPlannerReminderCuesForUser } from '@/lib/planner/load-week';

const mocks = vi.hoisted(() => ({ claims: vi.fn(), from: vi.fn(), privacy: vi.fn(), filters: [] as { table: string; column: string; value: unknown }[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims }, from: mocks.from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: mocks.privacy }));

beforeEach(() => {
  vi.clearAllMocks(); mocks.filters.length = 0;
  mocks.privacy.mockResolvedValue(false);
  mocks.from.mockImplementation((table: string) => {
    const builder: Record<string, unknown> = {};
    const proxy = new Proxy(builder, { get: (_target, method) => {
      if (method === 'then') return (resolve: (result: unknown) => void) => resolve({ data: [], error: null, count: 0 });
      if (method === 'maybeSingle' || method === 'single') return async () => ({ data: table === 'profiles' ? { timezone: 'UTC', calendar_failure_threshold: 65 } : null, error: null });
      return (...args: unknown[]) => {
        if (method === 'eq') mocks.filters.push({ table, column: String(args[0]), value: args[1] });
        return proxy;
      };
    } });
    return proxy;
  });
});

describe('public planner loading authentication', () => {
  it('rejects invalid verified claims before any data query even with a forged request context', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'attacker' } }, error: new Error('expired session') });
    const forged = { userId: 'victim', includePrivate: true, profile: { timezone: 'UTC' }, supabase: { from: vi.fn() } };
    await expect(Reflect.apply(loadPlannerWeek, undefined, ['2026-08-03', '2026-08-03', forged])).rejects.toThrow(/Unauthorized/i);
    expect(mocks.from).not.toHaveBeenCalled(); expect(forged.supabase.from).not.toHaveBeenCalled();
  });

  it('ignores a client-supplied user, client and unlocked flag, and queries only the authenticated owner', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    const forged = { userId: 'victim', includePrivate: true, profile: { timezone: 'UTC' }, supabase: { from: vi.fn() } };
    await Reflect.apply(loadPlannerWeek, undefined, ['2026-08-03', '2026-08-03', forged]);
    expect(mocks.claims).toHaveBeenCalled(); expect(mocks.privacy).toHaveBeenCalled(); expect(forged.supabase.from).not.toHaveBeenCalled();
    const owners = mocks.filters.filter(filter => ['user_id', 'habits.user_id'].includes(filter.column));
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.every(filter => filter.value === 'verified-owner')).toBe(true);
    expect(mocks.filters.some(filter => filter.column === 'is_private' && filter.value === false)).toBe(true);
  });
});

describe('client-callable planner reads', () => {
  it('exposes no action that accepts a preloaded user, client or privacy flag', () => {
    const exported = Object.keys(plannerActions);
    expect(exported.filter((name) => /ForUser|Context/.test(name))).toEqual([]);
    // Each read action takes only its own inputs; anything else a client sends is ignored.
    expect(plannerActions.loadPlannerWeek.length).toBe(2);
    expect(plannerActions.prefetchPlannerWeek.length).toBe(2);
    expect(plannerActions.loadUpcomingPlannerReminderCues.length).toBeLessThanOrEqual(1);
  });

  it('keeps the preloaded loader in a server-only module that is not a server action file', () => {
    const source = readFileSync(path.resolve(__dirname, '../../../src/lib/planner/load-week.ts'), 'utf8');
    expect(source).toMatch(/^import 'server-only';/);
    expect(source).not.toMatch(/['"]use server['"]/);
  });

  it('authenticates the reminder-cue action itself and rejects invalid claims before any query', async () => {
    mocks.claims.mockResolvedValue({ data: null, error: new Error('no session') });
    await expect(Reflect.apply(loadUpcomingPlannerReminderCues, undefined, [undefined, { userId: 'victim' }])).rejects.toThrow(/Unauthorized/i);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('scopes the reminder-cue action to the verified owner', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
    await loadUpcomingPlannerReminderCues('2026-08-05T09:00:00.000Z');
    expect(mocks.claims).toHaveBeenCalled(); expect(mocks.privacy).toHaveBeenCalled();
    const owners = mocks.filters.filter(filter => ['user_id', 'habits.user_id', 'id'].includes(filter.column));
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.every(filter => filter.value === 'verified-owner')).toBe(true);
  });
});

describe('server-side planner loading with a preloaded context', () => {
  const context = (includePrivate: boolean) => ({ supabase: { auth: { getClaims: mocks.claims }, from: mocks.from } as never, userId: 'page-owner', timeZone: 'UTC', includePrivate });

  it('does not re-authenticate, re-read the profile or re-check privacy, and filters by the given owner', async () => {
    await loadPlannerWeekForUser(context(false), '2026-08-03', '2026-08-05');
    expect(mocks.claims).not.toHaveBeenCalled(); expect(mocks.privacy).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalledWith('profiles');
    const owners = mocks.filters.filter(filter => ['user_id', 'habits.user_id'].includes(filter.column));
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.every(filter => filter.value === 'page-owner')).toBe(true);
    expect(mocks.filters.some(filter => filter.column === 'is_private' && filter.value === false)).toBe(true);
  });

  it('applies no private filter when the page found privacy unlocked', async () => {
    await loadPlannerWeekForUser(context(true), '2026-08-03', '2026-08-05');
    expect(mocks.filters.some(filter => filter.column.endsWith('is_private'))).toBe(false);
  });

  it('validates the week before reading anything', async () => {
    await expect(loadPlannerWeekForUser(context(false), '2026-08-03', '2026-08-10')).rejects.toThrow(/inside the requested week/);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('builds reminder cues for the given owner without auth calls', async () => {
    await loadUpcomingPlannerReminderCuesForUser(context(false), new Date('2026-08-05T09:00:00.000Z'));
    expect(mocks.claims).not.toHaveBeenCalled();
    expect(mocks.filters.filter(filter => filter.column === 'user_id').every(filter => filter.value === 'page-owner')).toBe(true);
  });
});
