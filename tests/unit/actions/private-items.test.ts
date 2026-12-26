import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deletePrivateItem } from '@/actions/private-items';

const db = vi.hoisted(() => ({ steps: [] as string[], deleted: [] as { id: string }[], tables: [] as string[], removeFiles: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => true }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const deletion = { eq: () => deletion, select: async () => { db.steps.push('row'); return { data: db.deleted, error: null }; } };
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
      storage: { from: () => ({ remove: db.removeFiles }) },
      from: (table: string) => {
        db.tables.push(table);
        return table === 'journal_attachments'
          ? { select: () => ({ eq: async () => ({ data: [{ url: 'user-1/2026-07-30/a.webp' }], error: null }) }) }
          : { delete: () => deletion };
      },
    };
  },
}));

beforeEach(() => {
  db.steps = [];
  db.tables = [];
  db.deleted = [{ id: 'entry-1' }];
  db.removeFiles.mockReset().mockImplementation(async () => { db.steps.push('files'); return { data: null, error: null }; });
});

describe('deletePrivateItem', () => {
  it('removes the image files of a private journal entry after its row', async () => {
    expect(await deletePrivateItem('journal', 'entry-1')).toEqual({ error: null });
    expect(db.steps).toEqual(['row', 'files']);
    expect(db.removeFiles).toHaveBeenCalledExactlyOnceWith(['user-1/2026-07-30/a.webp']);
  });

  it('keeps the image files when the entry is no longer private, so nothing was deleted', async () => {
    db.deleted = [];
    expect(await deletePrivateItem('journal', 'entry-1')).toEqual({ error: null });
    expect(db.removeFiles).not.toHaveBeenCalled();
  });

  it('never reaches the habits table, whatever the request says', async () => {
    await deletePrivateItem('habit' as never, 'habit-1');
    expect(db.tables).not.toContain('habits');
  });
});
