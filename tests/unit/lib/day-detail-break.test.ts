import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: vi.fn() }));

import { coveringBreak } from '@/lib/day-detail';

const row = (id: string, start_date: string, end_date: string, label: string | null) => ({ id, user_id: 'u', start_date, end_date, label, created_at: '', updated_at: '' });

describe('coveringBreak', () => {
  const breaks = [row('a', '2026-11-14', '2026-11-17', 'Trip'), row('b', '2026-11-20', '2026-11-20', null)];

  it('returns id, range and label of the break that covers the date', () => {
    expect(coveringBreak(breaks, '2026-11-15')).toEqual({ id: 'a', start: '2026-11-14', end: '2026-11-17', label: 'Trip' });
    expect(coveringBreak(breaks, '2026-11-20')).toEqual({ id: 'b', start: '2026-11-20', end: '2026-11-20', label: null });
  });

  it('includes both range boundaries', () => {
    expect(coveringBreak(breaks, '2026-11-14')?.id).toBe('a');
    expect(coveringBreak(breaks, '2026-11-17')?.id).toBe('a');
  });

  it('returns null when no break covers the date', () => {
    expect(coveringBreak(breaks, '2026-11-18')).toBeNull();
    expect(coveringBreak([], '2026-11-18')).toBeNull();
  });
});
