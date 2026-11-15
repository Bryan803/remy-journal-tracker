import { beforeEach, describe, expect, it, vi } from 'vitest';
import { savePushSubscription } from '@/actions/push';
import { createClient } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const sub = { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } };

function setup(zoneResult: { error: unknown } = { error: null }) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const is = vi.fn().mockResolvedValue(zoneResult);
  const eq = vi.fn(() => ({ is }));
  const update = vi.fn(() => ({ eq }));
  const from = vi.fn((table: string) => (table === 'profiles' ? { update } : { upsert }));
  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from,
  } as never);
  return { update, eq, is };
}

describe('savePushSubscription time zone', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves Intl timezone on subscribe when profile timezone is null', async () => {
    const { update, eq, is } = setup();
    expect(await savePushSubscription(sub, 'Asia/Jakarta')).toEqual({ error: null });
    expect(update).toHaveBeenCalledWith({ timezone: 'Asia/Jakarta' });
    expect(eq).toHaveBeenCalledWith('id', 'user-1');
    expect(is).toHaveBeenCalledWith('timezone', null);
  });

  it('does not overwrite an existing timezone', async () => {
    const { is } = setup();
    await savePushSubscription(sub, 'Asia/Jakarta');
    // The IS NULL guard is what leaves an existing zone untouched.
    expect(is).toHaveBeenCalledWith('timezone', null);
  });

  it('issues no profile update for an invalid or missing zone', async () => {
    const { update } = setup();
    await savePushSubscription(sub, 'Yesterday/Somewhere');
    await savePushSubscription(sub);
    expect(update).not.toHaveBeenCalled();
  });

  it('does not fail the subscription save when the zone update fails', async () => {
    setup({ error: new Error('db down') });
    expect(await savePushSubscription(sub, 'Asia/Jakarta')).toEqual({ error: null });
  });
});
