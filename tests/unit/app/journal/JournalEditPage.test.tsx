import { expect, it, vi } from 'vitest';
import JournalEditPage from '@/app/journal/[date]/edit/page';

const reads = vi.hoisted(() => ({ started: [] as string[], finishAttachments: () => {} }));

vi.mock('next/navigation', () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock('@/components/journal', () => ({ JournalDateNavigation: () => null, JournalEditor: () => null }));
vi.mock('@/lib/journal-page', () => ({
  loadJournalPageEntry: async () => ({
    userId: 'user-1',
    timeZone: 'UTC',
    entry: { id: 'entry-1' },
    supabase: {
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          order: () => query,
          then: (resolve: (value: unknown) => void) => {
            reads.started.push(table);
            const finish = () => resolve({ data: [], error: null });
            if (table === 'journal_attachments') reads.finishAttachments = finish;
            else finish();
          },
        };
        return query;
      },
    },
  }),
}));

it('reads templates without waiting for the attachments', async () => {
  const page = JournalEditPage({ params: Promise.resolve({ date: '2026-07-30' }) });
  await vi.waitFor(() => expect(reads.started).toEqual(['journal_attachments', 'journal_templates']));
  reads.finishAttachments();
  await expect(page).resolves.toBeTruthy();
});
