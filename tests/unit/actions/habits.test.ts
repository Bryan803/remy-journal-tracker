import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createHabit,
  updateHabit,
  deleteHabit,
  getHabits,
  getHabitById,
} from '@/actions/habits';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: () => ({
      insert: () => ({
        select: () => ({
          single: () => ({
            data: {
              id: 'habit-1',
              user_id: 'user-1',
              name: 'Test Habit',
              type: 'yes_no',
              schedule_type: 'daily',
              schedule_config: {},
              is_active: true,
            },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          select: () => ({
            single: () => ({
              data: { id: 'habit-1', name: 'Updated Habit' },
              error: null,
            }),
          }),
        }),
      }),
      delete: () => ({
        eq: () => ({
          eq: () => ({ error: null }),
        }),
      }),
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              data: [{ id: 'habit-1', name: 'Habit 1' }],
              error: null,
              limit: () => ({
                single: () => ({
                  data: { id: 'habit-1', name: 'Habit 1', completions: [] },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
    auth: {
      getUser: () => ({
        data: { user: { id: 'user-1' } },
        error: null,
      }),
    },
  }),
}));

describe('Habit CRUD Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createHabit', () => {
    it('should create a yes/no habit successfully', async () => {
      const result = await createHabit({
        name: 'Morning Exercise',
        description: 'Exercise every morning',
        type: 'yes_no',
        schedule_type: 'daily',
        schedule_config: {},
      });

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should create a count habit with target', async () => {
      const result = await createHabit({
        name: 'Drink Water',
        type: 'count',
        target_value: 8,
        target_unit: 'glasses',
        schedule_type: 'daily',
        schedule_config: {},
      });

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should create a timed habit', async () => {
      const result = await createHabit({
        name: 'Meditation',
        type: 'timed',
        target_value: 1800,
        target_unit: 'seconds',
        schedule_type: 'daily',
        schedule_config: {},
      });

      expect(result.error).toBeNull();
    });

    it('should create a habit with specific days schedule', async () => {
      const result = await createHabit({
        name: 'Gym',
        type: 'yes_no',
        schedule_type: 'specific_days',
        schedule_config: { days: [1, 3, 5] },
      });

      expect(result.error).toBeNull();
    });

    it('should create a habit with times per week schedule', async () => {
      const result = await createHabit({
        name: 'Running',
        type: 'yes_no',
        schedule_type: 'times_per_week',
        schedule_config: { times: 3 },
      });

      expect(result.error).toBeNull();
    });

    it('should create a habit with every X days schedule', async () => {
      const result = await createHabit({
        name: 'Deep Clean',
        type: 'yes_no',
        schedule_type: 'every_x_days',
        schedule_config: { interval: 7, start_date: '2024-01-01' },
      });

      expect(result.error).toBeNull();
    });
  });

  describe('updateHabit', () => {
    it('rejects invalid count button steps at the server boundary', async () => {
      for (const step of [0, -1, 1.5, 10001, Number.NaN]) {
        const result = await updateHabit('habit-1', { increment_step: step });
        expect(result.error?.message).toMatch(/increment step/i);
      }
    });
    it('should update habit name and description', async () => {
      const result = await updateHabit('habit-1', {
        name: 'Updated Name',
        description: 'Updated description',
      });

      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });

    it('should update habit schedule', async () => {
      const result = await updateHabit('habit-1', {
        schedule_type: 'specific_days',
        schedule_config: { days: [1, 2, 3, 4, 5] },
      });

      expect(result.error).toBeNull();
    });

    it('should update habit target value', async () => {
      const result = await updateHabit('habit-1', {
        target_value: 10,
      });

      expect(result.error).toBeNull();
    });
  });

  describe('deleteHabit', () => {
    it('should delete a habit', async () => {
      const result = await deleteHabit('habit-1');
      expect(result.error).toBeNull();
    });
  });

  describe('getHabits', () => {
    it('should get all active habits for user', async () => {
      const result = await getHabits();
      expect(result.error).toBeNull();
      expect(Array.isArray(result.data)).toBe(true);
    });
  });

  describe('getHabitById', () => {
    it('should get a single habit with recent completions', async () => {
      const result = await getHabitById('habit-1');
      expect(result.error).toBeNull();
      expect(result.data).toBeDefined();
    });
  });
});
