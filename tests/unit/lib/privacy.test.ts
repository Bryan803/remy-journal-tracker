import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockPrivate, unlockPrivate } from '@/actions/privacy';
import { isPrivacyUnlocked } from '@/lib/privacy';

const state = vi.hoisted(() => ({ userId: undefined as string | undefined, jar: new Map<string, string>() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string) => state.jar.set(name, value),
    delete: (name: string) => state.jar.delete(name),
  }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.userId ? { id: state.userId } : null }, error: null }),
      getClaims: async () => ({ data: state.userId ? { claims: { sub: state.userId } } : null, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { pin_hash: 'hash', unlock_duration_minutes: 15 }, error: null }) }) }) }),
    rpc: async () => ({ data: true, error: null }),
  }),
}));

const NOW = new Date('2026-03-10T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  state.jar.clear();
  state.userId = 'account-a';
});
afterEach(() => vi.useRealTimers());

describe('Private unlock', () => {
  it('unlocks only the account that entered the PIN', async () => {
    await unlockPrivate('123456');
    expect(await isPrivacyUnlocked()).toBe(true);

    state.userId = 'account-b';
    expect(await isPrivacyUnlocked()).toBe(false);
    state.userId = undefined;
    expect(await isPrivacyUnlocked()).toBe(false);
  });

  it('does not accept a cookie that names no account', async () => {
    state.jar.set('remy-private-until', String(NOW.getTime() + 60_000));
    expect(await isPrivacyUnlocked()).toBe(false);
  });

  it('expires after the chosen duration', async () => {
    await unlockPrivate('123456');
    vi.setSystemTime(new Date('2026-03-10T12:15:00Z'));
    expect(await isPrivacyUnlocked()).toBe(false);
  });

  it('locking clears the current account only', async () => {
    await unlockPrivate('123456');
    state.userId = 'account-b';
    await unlockPrivate('123456');
    await lockPrivate();
    expect(await isPrivacyUnlocked()).toBe(false);
    state.userId = 'account-a';
    expect(await isPrivacyUnlocked()).toBe(true);
  });
});
