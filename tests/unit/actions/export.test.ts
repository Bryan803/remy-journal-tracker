import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  exportHabits,
  exportCompletions,
  exportJournal,
} from '@/actions/export';

const mockHabitsData = [
  {
    id: 'habit-1',
    user_id: 'user-1',
    name: 'Morning Exercise',
    description: 'Exercise every morning',
    type: 'yes_no',
    target_value: null,
    target_unit: null,
    schedule_type: 'daily',
    schedule_config: {},
    is_active: true,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    category_id: 'cat-1',
    categories: {
      name: 'Health',
      color: '#10b981',
    },
  },
  {
    id: 'habit-2',
    user_id: 'user-1',
    name: 'Read Book',
    description: null,
    type: 'timed',
    target_value: 1800,
    target_unit: 'seconds',
    schedule_type: 'specific_days',
    schedule_config: { days: [1, 3, 5] },
    is_active: true,
    created_at: '2024-01-02T00:00:00Z',
    updated_at: '2024-01-02T00:00:00Z',
    category_id: null,
    categories: null,
  },
];

const mockCompletionsData = [
  {
    id: 'comp-1',
    habit_id: 'habit-1',
    completed_date: '2024-01-01',
    completed: true,
    value: null,
    input_text: null,
    input_image_url: null,
    note: 'Felt strong',
    created_at: '2024-01-01T12:00:00Z',
    habits: {
      user_id: 'user-1',
      name: 'Morning Exercise',
    },
  },
  {
    id: 'comp-2',
    habit_id: 'habit-2',
    completed_date: '2024-01-01',
    completed: true,
    value: 1800,
    input_text: 'Great session',
    input_image_url: null,
    created_at: '2024-01-01T14:00:00Z',
    habits: {
      user_id: 'user-1',
      name: 'Read Book',
    },
  },
];

const mockJournalData = [
  {
    id: 'journal-1',
    user_id: 'user-1',
    entry_date: '2024-01-01',
    content_markdown: '# Today was great\n\nI learned a lot.',
    created_at: '2024-01-01T20:00:00Z',
    updated_at: '2024-01-01T20:00:00Z',
    journal_attachments: [
      {
        id: 'att-1',
        type: 'image',
        url: 'https://example.com/image.jpg',
        caption: 'Sunset photo',
        position: 0,
      },
    ],
  },
  {
    id: 'journal-2',
    user_id: 'user-1',
    entry_date: '2024-01-02',
    content_markdown: 'Another productive day',
    created_at: '2024-01-02T20:00:00Z',
    updated_at: '2024-01-02T20:00:00Z',
    journal_attachments: [],
  },
];

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === 'habits') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                data: mockHabitsData,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'habit_completions') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                data: mockCompletionsData,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'journal_entries') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                data: mockJournalData,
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
  }),
}));

describe('Export Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('exportHabits', () => {
    it('should export habits as JSON with category info', async () => {
      const result = await exportHabits();

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data).toHaveLength(2);
    });

    it('should include habit details in export', async () => {
      const result = await exportHabits();

      expect(result.data?.[0]).toMatchObject({
        name: 'Morning Exercise',
        description: 'Exercise every morning',
        type: 'yes_no',
        schedule_type: 'daily',
        is_active: true,
        category_name: 'Health',
        category_color: '#10b981',
      });
    });

    it('should handle habits without categories', async () => {
      const result = await exportHabits();

      expect(result.data?.[1]).toMatchObject({
        name: 'Read Book',
        category_name: null,
        category_color: null,
      });
    });

    it('should not include user_id in export', async () => {
      const result = await exportHabits();

      expect(result.data?.[0]).not.toHaveProperty('user_id');
      expect(result.data?.[0]).not.toHaveProperty('id');
    });
  });

  describe('exportCompletions', () => {
    it('should export completions as CSV format', async () => {
      const result = await exportCompletions();

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(typeof result.data).toBe('string');
    });

    it('should include CSV headers', async () => {
      const result = await exportCompletions();

      const lines = result.data?.split('\n') || [];
      expect(lines[0]).toBe(
        'Habit Name,Date,Completed,Value,Input Text,Input Image URL,Submitted At,Completed At,Tracker Response,Note'
      );
    });

    it('should format completion rows correctly', async () => {
      const result = await exportCompletions();

      const lines = result.data?.split('\n') || [];
      expect(lines.length).toBeGreaterThan(1);
      expect(lines[1]).toContain('Morning Exercise');
      expect(lines[1]).toContain('2024-01-01');
      expect(lines[1]).toContain('true');
      expect(lines[1]).toContain('Felt strong');
    });

    it('should handle completions with values and input text', async () => {
      const result = await exportCompletions();

      const lines = result.data?.split('\n') || [];
      expect(lines[2]).toContain('Read Book');
      expect(lines[2]).toContain('1800');
      expect(lines[2]).toContain('Great session');
    });

    it('should properly format CSV with escaped quotes', async () => {
      const result = await exportCompletions();

      const lines = result.data?.split('\n') || [];
      expect(lines[1]).toContain('"Morning Exercise"');
      expect(lines[2]).toContain('"Read Book"');
      expect(lines[2]).toContain('"Great session"');
    });
  });

  describe('exportJournal', () => {
    it('should export journal entries as JSON', async () => {
      const result = await exportJournal();

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data).toHaveLength(2);
    });

    it('should include entry content and metadata', async () => {
      const result = await exportJournal();

      expect(result.data?.[0]).toMatchObject({
        date: '2024-01-01',
        content: '# Today was great\n\nI learned a lot.',
        created_at: '2024-01-01T20:00:00Z',
        updated_at: '2024-01-01T20:00:00Z',
      });
    });

    it('should include attachment metadata', async () => {
      const result = await exportJournal();

      expect(result.data?.[0].attachments).toHaveLength(1);
      expect(result.data?.[0].attachments[0]).toMatchObject({
        type: 'image',
        url: 'https://example.com/image.jpg',
        caption: 'Sunset photo',
      });
    });

    it('should handle entries without attachments', async () => {
      const result = await exportJournal();

      expect(result.data?.[1].attachments).toHaveLength(0);
    });

    it('should not include user_id in export', async () => {
      const result = await exportJournal();

      expect(result.data?.[0]).not.toHaveProperty('user_id');
      expect(result.data?.[0]).not.toHaveProperty('id');
    });
  });
});
