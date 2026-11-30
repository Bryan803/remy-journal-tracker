import { expect, it, vi } from 'vitest';
import { addAttachment } from '@/actions/journal';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const insert = vi.hoisted(() => vi.fn(() => ({ select: () => ({ single: async () => ({ data: { id: 'attachment' }, error: null }) }) })));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) }, from: (table: string) => table === 'journal_entries' ? { select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: { entry_date: '2026-09-30' }, error: null }) }) }) }) } : { select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }), insert } }) }));
it('persists original file metadata with the owned parent entry date', async () => {
  await addAttachment('entry', 'image', 'owner/2026-09-30/photo.webp', undefined, { original_filename: '写真.jpg', entry_date: '2025-01-01', mime_type: 'image/webp', file_size_bytes: 100 });
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ original_filename: '写真.jpg', entry_date: '2026-09-30', mime_type: 'image/webp', file_size_bytes: 100 }));
});
