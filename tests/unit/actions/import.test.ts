import { describe, it, expect, beforeEach, vi } from 'vitest';
import { importHabits } from '@/actions/import';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const validHabitsJSON = JSON.stringify([
  {
    name: 'Morning Exercise',
    description: 'Exercise every morning',
    type: 'yes_no',
    schedule_type: 'daily',
    schedule_config: {},
    category_name: 'Health',
    category_color: '#10b981',
    is_active: true,
  },
  {
    name: 'Read Book',
    type: 'timed',
    target_value: 1800,
    target_unit: 'seconds',
    schedule_type: 'specific_days',
    schedule_config: { days: [1, 3, 5] },
    is_active: true,
  },
]);

const invalidJSONString = 'not valid json {[';

let insertedHabits: any[] = [];
let insertedCategories: any[] = [];

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === 'habits') {
        return {
          select: () => ({
            eq: () => ({
              data: [],
              error: null,
            }),
          }),
          insert: (data: any) => {
            insertedHabits.push(data);
            return {
              data: { id: 'new-habit-id' },
              error: null,
            };
          },
        };
      }
      if (table === 'categories') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({
                  data: null,
                  error: null,
                }),
              }),
            }),
          }),
          insert: (data: any) => {
            insertedCategories.push(data);
            return {
              select: () => ({
                single: () => ({
                  data: { id: 'new-category-id', ...data },
                  error: null,
                }),
              }),
            };
          },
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

describe('Import Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertedHabits = [];
    insertedCategories = [];
  });

  describe('importHabits', () => {
    it('should import valid habits successfully', async () => {
      const result = await importHabits(validHabitsJSON);

      expect(result.success).toBe(true);
      expect(result.imported).toBe(2);
      expect(result.skipped).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject invalid JSON', async () => {
      const result = await importHabits(invalidJSONString);

      expect(result.success).toBe(false);
      expect(result.imported).toBe(0);
      expect(result.errors).toContain('Invalid JSON format');
    });

    it('should reject non-array JSON', async () => {
      const result = await importHabits(JSON.stringify({ habit: 'test' }));

      expect(result.success).toBe(false);
      expect(result.errors).toContain('JSON must be an array of habits');
    });

    it('should validate required fields', async () => {
      const missingNameJSON = JSON.stringify([
        { type: 'yes_no', schedule_type: 'daily' },
      ]);
      const result = await importHabits(missingNameJSON);

      expect(result.skipped).toBe(1);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('name is required');
    });

    it('should validate habit type enum', async () => {
      const invalidTypeJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'invalid_type',
          schedule_type: 'daily',
          schedule_config: {},
        },
      ]);
      const result = await importHabits(invalidTypeJSON);

      expect(result.skipped).toBeGreaterThan(0);
      expect(result.errors.some((e) => e.includes('invalid type'))).toBe(true);
    });

    it('should validate schedule type enum', async () => {
      const invalidScheduleJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'invalid_schedule',
          schedule_config: {},
        },
      ]);
      const result = await importHabits(invalidScheduleJSON);

      expect(result.skipped).toBe(1);
      expect(
        result.errors.some((e) => e.includes('invalid schedule_type'))
      ).toBe(true);
    });

    it('should validate specific_days schedule config', async () => {
      const invalidConfigJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'specific_days',
          schedule_config: { days: [10] },
        },
      ]);
      const result = await importHabits(invalidConfigJSON);

      expect(result.skipped).toBe(1);
      expect(
        result.errors.some((e) => e.includes('days must be numbers 0-6'))
      ).toBe(true);
    });

    it('should validate times_per_week schedule config', async () => {
      const invalidConfigJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'times_per_week',
          schedule_config: { times: 0 },
        },
      ]);
      const result = await importHabits(invalidConfigJSON);

      expect(result.skipped).toBe(1);
      expect(
        result.errors.some((e) =>
          e.includes('times_per_week requires times > 0')
        )
      ).toBe(true);
    });

    it('should validate every_x_days schedule config', async () => {
      const invalidConfigJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'every_x_days',
          schedule_config: { interval: 0 },
        },
      ]);
      const result = await importHabits(invalidConfigJSON);

      expect(result.skipped).toBe(1);
      expect(
        result.errors.some((e) => e.includes('every_x_days requires'))
      ).toBe(true);
    });

    it('should sanitize input strings', async () => {
      const xssJSON = JSON.stringify([
        {
          name: '<script>alert("xss")</script>Test',
          description: 'Test<>&"\'',
          type: 'yes_no',
          schedule_type: 'daily',
          schedule_config: {},
        },
      ]);
      const result = await importHabits(xssJSON);

      expect(result.imported).toBe(1);
      expect(insertedHabits[0].name).not.toContain('<script>');
      expect(insertedHabits[0].description).not.toContain('<>');
    });

    it('should create categories if they do not exist', async () => {
      const result = await importHabits(validHabitsJSON);

      expect(result.success).toBe(true);
      expect(insertedCategories.length).toBeGreaterThan(0);
      expect(insertedCategories[0]).toMatchObject({
        user_id: 'user-1',
        name: 'Health',
        color: '#10b981',
      });
    });

    it('should handle habits without categories', async () => {
      const noCategoryJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'daily',
          schedule_config: {},
        },
      ]);
      const result = await importHabits(noCategoryJSON);

      expect(result.success).toBe(true);
      expect(result.imported).toBe(1);
      expect(insertedHabits[0].category_id).toBeNull();
    });

    it('should set default is_active to true if not provided', async () => {
      const noActiveJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'daily',
          schedule_config: {},
        },
      ]);
      const result = await importHabits(noActiveJSON);

      expect(result.imported).toBe(1);
      expect(insertedHabits[0].is_active).toBe(true);
    });
  });

  describe('Duplicate handling', () => {
    it('should check for existing habit names', async () => {
      const duplicateJSON = JSON.stringify([
        {
          name: 'Test Habit',
          type: 'yes_no',
          schedule_type: 'daily',
          schedule_config: {},
        },
      ]);

      const result = await importHabits(duplicateJSON);

      expect(result.imported).toBe(1);
      expect(result.success).toBe(true);
    });
  });
});
