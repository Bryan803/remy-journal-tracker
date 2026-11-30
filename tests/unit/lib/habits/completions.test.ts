import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  recordCompletion,
  removeCompletion,
  getCompletionsForDateRange,
  getCompletionsForDateKeyRange,
  isHabitCompletedOnDate,
} from '@/lib/habits/completions';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getClaims: () => ({ data: { claims: { sub: 'user-1' } }, error: null }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            gte: () => ({
              lte: () => ({
                data: [],
                error: null,
              }),
            }),
            single: () => ({
              data: { completed: true },
              error: null,
            }),
            maybeSingle: () => ({ data: { id: 'habit-1', user_id: 'user-1', schedule_type: 'daily', schedule_config: {}, created_at: '2024-01-01T00:00:00Z' }, error: null }),
          }),
          gte: () => ({
            lte: () => ({
              data: [],
              error: null,
            }),
          }),
          maybeSingle: () => ({ data: table === 'habits' ? { id: 'habit-1', user_id: 'user-1', schedule_type: 'daily', schedule_config: {}, created_at: '2024-01-01T00:00:00Z' } : { timezone: 'UTC' }, error: null }),
        }),
      }),
      insert: () => ({
        select: () => ({
          single: () => ({
            data: null,
            error: null,
          }),
        }),
      }),
      upsert: () => ({
        select: () => ({
          single: () => ({
            data: null,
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
    }),
  }),
}));

describe('Habit Completions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('recordCompletion', () => {
    it('should record yes/no completion', async () => {
      const result = await recordCompletion({
        habitId: 'habit-1',
        dateKey: '2024-01-15',
        completed: true,
      });

      expect(result.error).toBeNull();
    });

    it('should record count completion with value', async () => {
      const result = await recordCompletion({
        habitId: 'habit-2',
        dateKey: '2024-01-15',
        completed: true,
        value: 8,
      });

      expect(result.error).toBeNull();
    });

    it('should record timed completion with seconds', async () => {
      const result = await recordCompletion({
        habitId: 'habit-3',
        dateKey: '2024-01-15',
        completed: true,
        value: 1800,
      });

      expect(result.error).toBeNull();
    });

    it('should record input completion with text', async () => {
      const result = await recordCompletion({
        habitId: 'habit-4',
        dateKey: '2024-01-15',
        completed: true,
        inputText: 'Grateful for family today',
      });

      expect(result.error).toBeNull();
    });

    it('should record input completion with image', async () => {
      const result = await recordCompletion({
        habitId: 'habit-4',
        dateKey: '2024-01-15',
        completed: true,
        inputImageUrl: 'https://example.com/image.jpg',
      });

      expect(result.error).toBeNull();
    });

    it('should upsert existing completion', async () => {
      const result1 = await recordCompletion({
        habitId: 'habit-1',
        dateKey: '2024-01-15',
        completed: false,
      });

      const result2 = await recordCompletion({
        habitId: 'habit-1',
        dateKey: '2024-01-15',
        completed: true,
      });

      expect(result1.error).toBeNull();
      expect(result2.error).toBeNull();
    });
  });

  describe('removeCompletion', () => {
    it('should remove completion for given habit and date', async () => {
      const result = await removeCompletion('habit-1', new Date('2024-01-15'));
      expect(result.error).toBeNull();
    });
  });

  describe('getCompletionsForDateRange', () => {
    it('should fetch completions for date range', async () => {
      const result = await getCompletionsForDateRange(
        'user-1',
        new Date('2024-01-01'),
        new Date('2024-01-31')
      );

      expect(result.error).toBeNull();
      expect(Array.isArray(result.data)).toBe(true);
    });

    it('should handle single day range', async () => {
      const date = new Date('2024-01-15');
      const result = await getCompletionsForDateRange('user-1', date, date);

      expect(result.error).toBeNull();
    });
  });

  it('fetches a stable DATE range without converting it through a Date', async () => {
    const result = await getCompletionsForDateKeyRange('user-1', '2026-08-01', '2026-08-31');
    expect(result.error).toBeNull();
  });

  describe('isHabitCompletedOnDate', () => {
    it('should return true when habit is completed on date', async () => {
      const result = await isHabitCompletedOnDate(
        'habit-1',
        new Date('2024-01-15')
      );
      expect(typeof result).toBe('boolean');
    });
  });
});
