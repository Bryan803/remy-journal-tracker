import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({ claims: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims }, from: mocks.from }) }));

import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';

beforeEach(() => vi.clearAllMocks());

describe('current request auth/profile', () => {
  it('does not read a profile for a rejected session, even if a subject was returned', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'untrusted' } }, error: new Error('expired') });
    expect((await getCurrentUserClaims()).data).toBeNull();
    expect((await getCurrentProfile()).data).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('always scopes the profile to the subject verified by the server', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-user' } }, error: null });
    const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: { timezone: 'Asia/Jakarta', calendar_failure_threshold: 65 }, error: null }) };
    query.select.mockReturnValue(query); query.eq.mockReturnValue(query); mocks.from.mockReturnValue(query);
    expect((await getCurrentProfile()).data?.timezone).toBe('Asia/Jakarta');
    expect(mocks.from).toHaveBeenCalledWith('profiles');
    expect(query.eq).toHaveBeenCalledWith('id', 'verified-user');
  });
});
