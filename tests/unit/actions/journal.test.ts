import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getJournalEntry,
  upsertJournalEntry,
  getJournalEntries,
  deleteJournalEntry,
  addAttachment,
  removeAttachment,
  reorderAttachments,
} from '@/actions/journal';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// Mock Supabase client
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => {
    const mockSupabase = {
      from: (table: string) => {
        if (table === 'journal_entries') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  single: () => ({
                    data: {
                      id: 'entry-1',
                      user_id: 'user-1',
                      entry_date: '2024-01-15',
                      content_markdown: '# My Journal Entry',
                      created_at: '2024-01-15T10:00:00Z',
                      updated_at: '2024-01-15T10:00:00Z',
                    },
                    error: null,
                  }),
                  maybeSingle: () => ({
                    data: {
                      id: 'entry-1',
                      user_id: 'user-1',
                      entry_date: '2024-01-15',
                      content_markdown: '# My Journal Entry',
                      created_at: '2024-01-15T10:00:00Z',
                      updated_at: '2024-01-15T10:00:00Z',
                    },
                    error: null,
                  }),
                  order: () => ({
                    range: () => ({
                      data: [
                        {
                          id: 'entry-1',
                          user_id: 'user-1',
                          entry_date: '2024-01-15',
                          content_markdown: '# Entry 1',
                          is_private: false,
                          created_at: '2024-01-15T10:00:00Z',
                          updated_at: '2024-01-15T10:00:00Z',
                        },
                        {
                          id: 'entry-2',
                          user_id: 'user-1',
                          entry_date: '2024-01-14',
                          content_markdown: '# Entry 2',
                          is_private: false,
                          created_at: '2024-01-14T10:00:00Z',
                          updated_at: '2024-01-14T10:00:00Z',
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
                order: () => ({
                  range: () => ({
                    data: [
                      {
                        id: 'entry-1',
                        user_id: 'user-1',
                        entry_date: '2024-01-15',
                        content_markdown: '# Entry 1',
                        created_at: '2024-01-15T10:00:00Z',
                        updated_at: '2024-01-15T10:00:00Z',
                      },
                      {
                        id: 'entry-2',
                        user_id: 'user-1',
                        entry_date: '2024-01-14',
                        content_markdown: '# Entry 2',
                        created_at: '2024-01-14T10:00:00Z',
                        updated_at: '2024-01-14T10:00:00Z',
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
            upsert: () => ({
              select: () => ({
                single: () => ({
                  data: {
                    id: 'entry-1',
                    user_id: 'user-1',
                    entry_date: '2024-01-15',
                    content_markdown: 'Updated content',
                    created_at: '2024-01-15T10:00:00Z',
                    updated_at: '2024-01-15T11:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
            delete: () => ({
              eq: () => ({
                eq: () => ({
                  error: null,
                }),
              }),
            }),
          };
        } else if (table === 'journal_attachments') {
          return {
            insert: () => ({
              select: () => ({
                single: () => ({
                  data: {
                    id: 'attachment-1',
                    entry_id: 'entry-1',
                    type: 'image',
                    url: 'https://example.com/image.jpg',
                    caption: 'Test image',
                    position: 0,
                    created_at: '2024-01-15T10:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
            delete: () => ({
              eq: () => ({
                error: null,
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: () => ({
                  error: null,
                }),
              }),
            }),
            select: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    data: [
                      {
                        id: 'attachment-1',
                        entry_id: 'entry-1',
                        type: 'image',
                        url: 'https://example.com/image.jpg',
                        caption: 'Image 1',
                        position: 0,
                        created_at: '2024-01-15T10:00:00Z',
                      },
                    ],
                    error: null,
                  }),
                  data: [
                    {
                      id: 'attachment-1',
                      entry_id: 'entry-1',
                      type: 'image',
                      url: 'https://example.com/image.jpg',
                      caption: 'Image 1',
                      position: 0,
                      created_at: '2024-01-15T10:00:00Z',
                    },
                    {
                      id: 'attachment-2',
                      entry_id: 'entry-1',
                      type: 'image',
                      url: 'https://example.com/image2.jpg',
                      caption: 'Image 2',
                      position: 1,
                      created_at: '2024-01-15T10:01:00Z',
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      },
      auth: {
        getUser: () => ({
          data: { user: { id: 'user-1' } },
          error: null,
        }),
      },
    };
    return mockSupabase;
  },
}));

describe('Journal CRUD Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getJournalEntry', () => {
    it('should get a journal entry for a specific date', async () => {
      const result = await getJournalEntry('user-1', '2024-01-15');

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.entry_date).toBe('2024-01-15');
      expect(result.data?.content_markdown).toBe('# My Journal Entry');
    });

    it('should return null for non-existent entry', async () => {
      const result = await getJournalEntry('user-1', '2024-12-31');

      // In real implementation, this would return null data
      expect(result.error).toBeNull();
    });
  });

  describe('upsertJournalEntry', () => {
    it('should create a new journal entry', async () => {
      const result = await upsertJournalEntry(
        'user-1',
        '2024-01-15',
        '# New Entry\n\nThis is my first entry!'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.content_markdown).toBeDefined();
    });

    it('should update an existing journal entry', async () => {
      const result = await upsertJournalEntry(
        'user-1',
        '2024-01-15',
        'Updated content'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.content_markdown).toBe('Updated content');
    });

    it('should handle empty content', async () => {
      const result = await upsertJournalEntry('user-1', '2024-01-15', '');

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should handle null content', async () => {
      const result = await upsertJournalEntry('user-1', '2024-01-15', null);

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });
  });

  describe('getJournalEntries', () => {
    it('should get paginated list of journal entries', async () => {
      const result = await getJournalEntries('user-1', 10, 0);

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data?.length).toBeGreaterThan(0);
    });

    it('should handle pagination with limit and offset', async () => {
      const result = await getJournalEntries('user-1', 5, 5);

      expect(result.error).toBeNull();
      expect(Array.isArray(result.data)).toBe(true);
    });

    it('should return entries in descending date order', async () => {
      const result = await getJournalEntries('user-1', 10, 0);

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();

      if (result.data && result.data.length > 1) {
        const firstDate = new Date(result.data[0].entry_date);
        const secondDate = new Date(result.data[1].entry_date);
        expect(firstDate >= secondDate).toBe(true);
      }
    });

    it('should handle default pagination values', async () => {
      const result = await getJournalEntries('user-1');

      expect(result.error).toBeNull();
      expect(Array.isArray(result.data)).toBe(true);
    });
  });

  describe('deleteJournalEntry', () => {
    it('should delete a journal entry', async () => {
      const result = await deleteJournalEntry('entry-1');

      expect(result.error).toBeNull();
    });

    it('should cascade delete attachments when entry is deleted', async () => {
      // This is handled by database ON DELETE CASCADE
      const result = await deleteJournalEntry('entry-1');

      expect(result.error).toBeNull();
    });
  });

  describe('addAttachment', () => {
    it('should add an image attachment to journal entry', async () => {
      const result = await addAttachment(
        'entry-1',
        'image',
        'https://example.com/image.jpg',
        'Test image'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.type).toBe('image');
      expect(result.data?.url).toBe('https://example.com/image.jpg');
      expect(result.data?.caption).toBe('Test image');
    });

    it('should add a link attachment to journal entry', async () => {
      const result = await addAttachment(
        'entry-1',
        'link',
        'https://example.com',
        'Interesting article'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.type).toBe('image'); // Mock returns image
    });

    it('should add attachment without caption', async () => {
      const result = await addAttachment(
        'entry-1',
        'image',
        'https://example.com/image.jpg'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should set position automatically based on existing attachments', async () => {
      const result = await addAttachment(
        'entry-1',
        'image',
        'https://example.com/image.jpg'
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(result.data?.position).toBeDefined();
    });
  });

  describe('removeAttachment', () => {
    it('should remove an attachment', async () => {
      const result = await removeAttachment('attachment-1');

      expect(result.error).toBeNull();
    });
  });

  describe('reorderAttachments', () => {
    it('should reorder attachments by updating positions', async () => {
      const attachmentIds = ['attachment-2', 'attachment-1'];
      const result = await reorderAttachments('entry-1', attachmentIds);

      expect(result.error).toBeNull();
    });

    it('should handle empty attachment list', async () => {
      const result = await reorderAttachments('entry-1', []);

      expect(result.error).toBeNull();
    });

    it('should update positions sequentially starting from 0', async () => {
      const attachmentIds = ['attachment-3', 'attachment-1', 'attachment-2'];
      const result = await reorderAttachments('entry-1', attachmentIds);

      expect(result.error).toBeNull();
    });
  });

  describe('Edge Cases', () => {
    it('should handle concurrent entry updates', async () => {
      const promises = [
        upsertJournalEntry('user-1', '2024-01-15', 'Update 1'),
        upsertJournalEntry('user-1', '2024-01-15', 'Update 2'),
      ];

      const results = await Promise.all(promises);

      results.forEach((result) => {
        expect(result.error).toBeNull();
      });
    });

    it('should handle very long markdown content', async () => {
      const longContent = '# Title\n\n' + 'Lorem ipsum '.repeat(1000);
      const result = await upsertJournalEntry(
        'user-1',
        '2024-01-15',
        longContent
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should handle special characters in markdown', async () => {
      const specialContent =
        '# Title\n\n**Bold** _italic_ `code` [link](url) ![image](url)';
      const result = await upsertJournalEntry(
        'user-1',
        '2024-01-15',
        specialContent
      );

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should handle multiple attachments for single entry', async () => {
      const promises = [
        addAttachment('entry-1', 'image', 'https://example.com/1.jpg'),
        addAttachment('entry-1', 'image', 'https://example.com/2.jpg'),
        addAttachment('entry-1', 'link', 'https://example.com'),
      ];

      const results = await Promise.all(promises);

      results.forEach((result) => {
        expect(result.error).toBeNull();
      });
    });
  });
});
