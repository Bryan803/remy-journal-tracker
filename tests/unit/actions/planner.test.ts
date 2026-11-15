import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setPlannerBlockException } from '@/actions/planner';

const from = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));

/** planner_blocks lookup returns `block`; planner_block_exceptions upsert echoes the row. */
function tables(block: { source_type: 'task' | 'habit' } | null) {
  const upsert = vi.fn((row: Record<string, unknown>) => ({ select: () => ({ single: async () => ({ data: { id: 'x', ...row }, error: null }) }) }));
  const filters: string[] = [];
  from.mockImplementation((table: string) => {
    if (table === 'planner_blocks') {
      const builder = {
        select: () => builder,
        eq: (column: string, value: string) => { filters.push(`${column}=${value}`); return builder; },
        maybeSingle: async () => ({ data: block, error: null }),
      };
      return builder;
    }
    return { upsert };
  });
  return { upsert, filters };
}

describe('setPlannerBlockException', () => {
  beforeEach(() => from.mockReset());

  it('rejects skipping a task block (task sessions are deleted, not skipped)', async () => {
    const { upsert, filters } = tables({ source_type: 'task' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { skipped: true });
    expect(result.error).toMatch(/task/i);
    expect(upsert).not.toHaveBeenCalled();
    expect(filters).toEqual(expect.arrayContaining(['id=b1', 'user_id=user-1']));
  });

  it('rejects skipping a block that is not the user’s', async () => {
    const { upsert } = tables(null);
    expect((await setPlannerBlockException('b1', '2026-08-26', { skipped: true })).error).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('allows skipping a habit block', async () => {
    const { upsert } = tables({ source_type: 'habit' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { skipped: true });
    expect(result.error).toBeNull();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ block_id: 'b1', is_skipped: true }), expect.anything());
  });

  it('still moves a task block without a skip check', async () => {
    const { upsert } = tables({ source_type: 'task' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { movedDate: '2026-08-27' });
    expect(result.error).toBeNull();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ is_skipped: false, moved_date: '2026-08-27' }), expect.anything());
  });
});
