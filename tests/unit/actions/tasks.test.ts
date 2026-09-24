import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTask } from '@/actions/tasks';

const from = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

describe('task action validation', () => {
  beforeEach(() => from.mockClear());

  it('rejects blank and oversized names before querying the table', async () => {
    expect((await createTask({ name: '   ' })).error?.message).toMatch(/between 1 and 200/);
    expect((await createTask({ name: 'x'.repeat(201) })).error?.message).toMatch(/between 1 and 200/);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects effort outside the integer 1–5 range', async () => {
    expect((await createTask({ name: 'Task', effort: 1.5 })).error?.message).toMatch(/whole number/);
    expect((await createTask({ name: 'Task', effort: 6 })).error?.message).toMatch(/whole number/);
    expect(from).not.toHaveBeenCalled();
  });
});
