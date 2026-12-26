import { expect, it, vi } from 'vitest';
import { createJournalTemplate, updateJournalTemplate } from '@/actions/journal-templates';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/server-client', () => ({ getClaimsClient: async () => ({ supabase: { from }, userId: 'user-1' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const input = { name: '  ', content: 'Three good things' };

it.each([
  ['create', () => createJournalTemplate(input)],
  ['update', () => updateJournalTemplate('template-1', input)],
])('%s rejects a template without a name and says why', async (_name, run) => {
  // A plain object: production React drops the text of a returned Error.
  expect((await run()).error).toEqual({ name: 'Error', message: 'Give this template a name.' });
  expect(from).not.toHaveBeenCalled();
});
