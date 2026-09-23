import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateTimeZone } from '@/actions/preferences';
import { createClient } from '@/lib/supabase/server';
import { isRecognizedTimeZone } from '@/lib/time-zone';
import { revalidatePath } from 'next/cache';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

describe('time zone preferences', () => {
  beforeEach(() => vi.clearAllMocks());

  it('recognizes IANA time zones and rejects invalid input', () => {
    expect(isRecognizedTimeZone('Asia/Jakarta')).toBe(true);
    expect(isRecognizedTimeZone('UTC')).toBe(true);
    expect(isRecognizedTimeZone('Yesterday/Somewhere')).toBe(false);
    expect(isRecognizedTimeZone(' Asia/Jakarta')).toBe(false);
    expect(isRecognizedTimeZone('+07:00')).toBe(false);
  });

  it('rejects an invalid time zone before opening a database client', async () => {
    const result = await updateTimeZone('Yesterday/Somewhere');
    expect(result.error?.message).toMatch(/recognized time zone/i);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('updates only the signed-in profile with a valid time zone', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq }));
    vi.mocked(createClient).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
      from: () => ({ update }),
    } as never);

    expect(await updateTimeZone('Asia/Jakarta')).toEqual({ error: null });
    expect(update).toHaveBeenCalledWith({ timezone: 'Asia/Jakarta' });
    expect(eq).toHaveBeenCalledWith('id', 'user-1');
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
  });
});
