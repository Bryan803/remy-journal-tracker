import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  exportHabits,
  exportCompletions,
  exportJournal,
  exportPlanner,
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

let unlocked = false;
let tables: Record<string, any[]> = {};
/** `table:from` of a page that fails. */
let failingPage = '';

vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => unlocked }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        // Answers like the hosted database: at most 1000 rows per request.
        range: (from: number, to: number) =>
          failingPage === `${table}:${from}`
            ? { data: null, error: { message: 'page failed' } }
            : { data: (tables[table] ?? []).slice(from, Math.min(to + 1, from + 1000)), error: null },
      };
      return query;
    },
    auth: {
      getUser: () => ({
        data: { user: { id: 'user-1' } },
        error: null,
      }),
      getClaims: () => ({
        data: { claims: { sub: 'user-1' } },
        error: null,
      }),
    },
  }),
}));

describe('Export Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    unlocked = false;
    failingPage = '';
    tables = {
      habits: mockHabitsData,
      habit_completions: mockCompletionsData,
      journal_entries: mockJournalData,
    };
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

  describe('Private lock', () => {
    beforeEach(() => {
      tables = {
        habits: [...mockHabitsData, { ...mockHabitsData[0], id: 'habit-3', name: 'Secret habit', is_private: true }],
        habit_completions: [
          ...mockCompletionsData,
          { ...mockCompletionsData[0], id: 'comp-3', habit_id: 'habit-3', habits: { user_id: 'user-1', name: 'Secret habit', is_private: true } },
        ],
        journal_entries: [...mockJournalData, { ...mockJournalData[0], id: 'journal-3', content_markdown: 'Secret entry', is_private: true }],
        planner_calendars: [{ id: 'cal-open', is_private: false }, { id: 'cal-secret', is_private: true }],
        planner_events: [{ id: 'event-open', calendar_id: 'cal-open' }, { id: 'event-secret', calendar_id: 'cal-secret' }],
        planner_event_exceptions: [{ id: 'ex-open', event_id: 'event-open' }, { id: 'ex-secret', event_id: 'event-secret' }],
        planner_blocks: [{ id: 'block-open', habit_id: 'habit-1' }, { id: 'block-secret', habit_id: 'habit-3' }],
        planner_block_exceptions: [{ id: 'skip-open', block_id: 'block-open' }, { id: 'skip-secret', block_id: 'block-secret' }],
        categories: [{ id: 'cat-1' }],
        planner_day_logs: [{ id: 'log-open', is_private: false }, { id: 'log-secret', is_private: true }],
        planner_external_calendars: [{ id: 'ext-open', is_private: false }, { id: 'ext-secret', is_private: true }],
        planner_external_events: [
          { id: 'seen', external_calendar_id: 'ext-open', is_private: false },
          { id: 'hidden-own', external_calendar_id: 'ext-open', is_private: true },
          { id: 'hidden-parent', external_calendar_id: 'ext-secret', is_private: false },
        ],
      };
    });

    const ids = (rows: unknown[] | undefined) => (rows as Array<{ id: string }>).map((row) => row.id);

    it('leaves private rows and their children out of every download while locked', async () => {
      expect((await exportHabits()).data?.map((habit) => habit.name)).toEqual(['Morning Exercise', 'Read Book']);
      expect((await exportCompletions()).data).not.toContain('Secret habit');
      expect((await exportJournal()).data?.map((entry) => entry.content)).not.toContain('Secret entry');
      const planner = (await exportPlanner()).data!;
      expect(ids(planner.calendars)).toEqual(['cal-open']);
      expect(ids(planner.events)).toEqual(['event-open']);
      expect(ids(planner.event_exceptions)).toEqual(['ex-open']);
      expect(ids(planner.blocks)).toEqual(['block-open']);
      expect(ids(planner.block_exceptions)).toEqual(['skip-open']);
      expect(ids(planner.day_logs)).toEqual(['log-open']);
      expect(ids(planner.external_calendars)).toEqual(['ext-open']);
      expect(ids(planner.external_events)).toEqual(['seen']);
    });

    it('includes private rows once unlocked', async () => {
      unlocked = true;
      expect((await exportHabits()).data?.[2]).toMatchObject({ name: 'Secret habit', is_private: true });
      expect((await exportCompletions()).data).toContain('Secret habit');
      expect((await exportJournal()).data?.map((entry) => entry.content)).toContain('Secret entry');
      const planner = (await exportPlanner()).data!;
      expect(ids(planner.events)).toEqual(['event-open', 'event-secret']);
      expect(ids(planner.external_events)).toEqual(['seen', 'hidden-own', 'hidden-parent']);
    });
  });

  describe('large accounts', () => {
    const many = <T extends object>(row: T) => Array.from({ length: 1001 }, (_, index) => ({ ...row, id: `row-${index}` }));

    beforeEach(() => {
      tables = {
        habits: many(mockHabitsData[0]),
        habit_completions: many(mockCompletionsData[0]),
        journal_entries: many(mockJournalData[1]),
        planner_day_logs: many({ is_private: false }),
        planner_external_calendars: [{ id: 'ext-open' }],
        planner_external_events: many({ external_calendar_id: 'ext-open' }),
      };
    });

    it('includes the rows past the first page', async () => {
      expect((await exportHabits()).data).toHaveLength(1001);
      expect((await exportCompletions()).data?.split('\n')).toHaveLength(1002);
      expect((await exportJournal()).data).toHaveLength(1001);
      const planner = (await exportPlanner()).data!;
      expect(planner.day_logs).toHaveLength(1001);
      expect(planner.external_events).toHaveLength(1001);
    });

    it.each([
      ['habits', exportHabits],
      ['habit_completions', exportCompletions],
      ['journal_entries', exportJournal],
      ['planner_day_logs', exportPlanner],
      ['planner_external_events', exportPlanner],
    ])('fails instead of returning part of %s', async (table, download) => {
      failingPage = `${table}:1000`;
      const result = await download();
      expect(result.data).toBeNull();
      expect(result.error?.message).toContain('page failed');
    });
  });

  it('writes the habit settings an import needs', async () => {
    tables = { habits: [{ ...mockHabitsData[0], increment_step: 5, allow_over_target: true, carry_over: true, is_private: false }] };
    expect((await exportHabits()).data?.[0]).toMatchObject({ increment_step: 5, allow_over_target: true, carry_over: true, is_private: false });
  });

  it('keeps spreadsheet formulas and separators as plain text in the CSV', async () => {
    tables = {
      habit_completions: [{
        ...mockCompletionsData[0],
        input_text: '+1+1',
        input_image_url: 'https://example.com/a,"b".png',
        note: '@SUM(A1)',
        habits: { user_id: 'user-1', name: '=1+1' },
      }],
    };
    const row = (await exportCompletions()).data!.split('\n')[1];
    expect(row.startsWith(`"'=1+1",`)).toBe(true);
    expect(row).toContain(`,"'+1+1","https://example.com/a,""b"".png",`);
    expect(row.endsWith(`,"'@SUM(A1)"`)).toBe(true);
  });
});
