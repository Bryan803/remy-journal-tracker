import { describe, it, expect, beforeEach, vi } from 'vitest';
import { importHabits } from '@/actions/import';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

let unlocked = false;
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => unlocked }));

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
    unlocked = false;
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

  describe('habit settings and limits', () => {
    const base = { name: 'Habit', type: 'yes_no', schedule_type: 'daily', schedule_config: {} };
    const run = (...rows: unknown[]) => importHabits(JSON.stringify(rows));

    it('keeps the step, over-target, carry-over and private settings', async () => {
      unlocked = true;
      const result = await run(
        { ...base, name: 'Water', type: 'count', increment_step: 5, allow_over_target: true },
        { ...base, name: 'Gym', schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true, is_private: true },
      );

      expect(result.success).toBe(true);
      expect(insertedHabits[0]).toMatchObject({ increment_step: 5, allow_over_target: true, carry_over: false, is_private: false });
      expect(insertedHabits[1]).toMatchObject({ increment_step: null, allow_over_target: false, carry_over: true, is_private: true });
    });

    it('applies the same rules to those settings as saving a habit', async () => {
      const result = await run(
        { ...base, increment_step: 5, allow_over_target: true, carry_over: true },
        { ...base, name: 'Bad step', type: 'count', increment_step: 0 },
      );

      expect(insertedHabits).toHaveLength(1);
      expect(insertedHabits[0]).toMatchObject({ increment_step: null, allow_over_target: false, carry_over: false });
      expect(result.errors).toEqual(['Habit 2: Increment step must be an integer from 1 to 10000.']);
    });

    it('refuses a private habit while Private is locked', async () => {
      const result = await run({ ...base, is_private: true }, { ...base, name: 'Open' });

      expect(result).toMatchObject({ imported: 1, skipped: 1 });
      expect(result.errors).toEqual(['Habit 1: unlock Private to import a private habit']);
      expect(insertedHabits.map((habit) => habit.name)).toEqual(['Open']);
    });

    it('keeps ampersands, quotes and apostrophes', async () => {
      await run({ ...base, name: 'Read & reflect', description: `Mum's "book"` });

      expect(insertedHabits[0]).toMatchObject({ name: 'Read & reflect', description: `Mum's "book"` });
    });

    it('reports text over the limit instead of cutting it', async () => {
      const result = await run(
        { ...base, name: 'n'.repeat(80), description: 'd'.repeat(200) },
        { ...base, name: 'n'.repeat(81) },
        { ...base, description: 'd'.repeat(201) },
        { ...base, type: 'count', target_unit: 'u'.repeat(81) },
        { ...base, type: 'tracker', tracker_positive_label: 'y'.repeat(81) },
        { ...base, category_name: 'c'.repeat(61), category_color: '#10b981' },
      );

      expect(result).toMatchObject({ imported: 1, skipped: 5 });
      expect(result.errors).toEqual([
        'Habit 2: Name must be 80 characters or fewer',
        'Habit 3: Description must be 200 characters or fewer',
        'Habit 4: Unit must be 80 characters or fewer',
        'Habit 5: Tracker label must be 80 characters or fewer',
        'Habit 6: Category name must be 60 characters or fewer',
      ]);
      expect(insertedCategories).toHaveLength(0);
    });

    it('does not rename a duplicate past the name limit', async () => {
      const name = 'n'.repeat(80);
      const result = await run({ ...base, name }, { ...base, name });

      expect(result).toMatchObject({ imported: 1, skipped: 1 });
      expect(result.errors[0]).toContain('Habit 2: Name must be 80 characters or fewer');
    });

    it('counts rows that are not objects and imports the rest', async () => {
      const result = await run({ ...base, name: 'First' }, null, 'text', [], { ...base, name: 'Last' });

      expect(result).toMatchObject({ imported: 2, skipped: 3 });
      expect(result.errors[0]).toBe('Habit 2: must be a habit object');
    });

    it('creates a shared category once', async () => {
      const category = { category_name: 'Health', category_color: '#10b981' };
      await run({ ...base, name: 'One', ...category }, { ...base, name: 'Two', ...category });

      expect(insertedCategories).toHaveLength(1);
      expect(insertedHabits.map((habit) => habit.category_id)).toEqual(['new-category-id', 'new-category-id']);
    });
  });
});
