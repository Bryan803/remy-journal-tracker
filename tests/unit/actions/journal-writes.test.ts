import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteJournalEntry, upsertJournalEntry } from '@/actions/journal';

const db = vi.hoisted(() => ({
  steps: [] as string[],
  upsert: vi.fn(),
  deleteError: null as Error | null,
  removeFiles: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    storage: { from: () => ({ remove: db.removeFiles }) },
    from: (table: string) => table === 'journal_attachments'
      ? { select: () => ({ eq: async () => ({ data: [{ url: 'user-1/2026-07-30/a.webp' }, { url: 'https://example.com/page' }], error: null }) }) }
      : {
        upsert: (row: unknown) => { db.upsert(row); return { select: () => ({ single: async () => ({ data: row, error: null }) }) }; },
        delete: () => ({ eq: () => ({ eq: async () => { db.steps.push('row'); return { error: db.deleteError }; } }) }),
      },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  db.steps = [];
  db.deleteError = null;
  db.removeFiles.mockImplementation(async () => { db.steps.push('files'); return { data: null, error: null }; });
});

describe('journal writes', () => {
  it('writes privacy only when it is sent', async () => {
    await upsertJournalEntry('user-1', '2026-07-30', 'Text');
    expect(db.upsert.mock.calls[0][0]).not.toHaveProperty('is_private');
    await upsertJournalEntry('user-1', '2026-07-30', 'Text', false);
    expect(db.upsert.mock.calls[1][0]).toHaveProperty('is_private', false);
    await upsertJournalEntry('user-1', '2026-07-30', 'Text', true);
    expect(db.upsert.mock.calls[2][0]).toHaveProperty('is_private', true);
  });

  it('removes the image files of a deleted entry after its row', async () => {
    expect(await deleteJournalEntry('entry-1')).toEqual({ error: null });
    expect(db.steps).toEqual(['row', 'files']);
    expect(db.removeFiles).toHaveBeenCalledExactlyOnceWith(['user-1/2026-07-30/a.webp']);
  });

  it('keeps the image files when the entry could not be deleted', async () => {
    db.deleteError = new Error('offline');
    expect((await deleteJournalEntry('entry-1')).error).toBe(db.deleteError);
    expect(db.removeFiles).not.toHaveBeenCalled();
  });

  it('still reports the entry as deleted when storage is unreachable', async () => {
    db.removeFiles.mockRejectedValue(new Error('offline'));
    expect(await deleteJournalEntry('entry-1')).toEqual({ error: null });
  });
});
