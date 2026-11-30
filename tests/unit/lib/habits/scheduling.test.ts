import { describe, it, expect } from 'vitest';
import {
  isHabitDueOnDate as isHabitDueOnDateForKey,
  getHabitsDueOnDate as getHabitsDueOnDateForKey,
  calculateCompletionPercentage as calculateCompletionPercentageForKey,
  isHabitAvailableOnDate,
} from '@/lib/habits/scheduling';
import type { Habit, HabitCompletion } from '@/types/database';

// Legacy fixtures use UTC Dates; the production contract uses explicit date keys and timezone.
const isHabitDueOnDate = (habit: Habit, date: Date) => isHabitDueOnDateForKey(habit, date.toISOString().slice(0, 10), 'UTC');
const getHabitsDueOnDate = (habits: Habit[], date: Date) => getHabitsDueOnDateForKey(habits, date.toISOString().slice(0, 10), 'UTC');
const calculateCompletionPercentage = (habits: Habit[], completions: HabitCompletion[], date: Date) => calculateCompletionPercentageForKey(habits, completions, date.toISOString().slice(0, 10), 'UTC');

describe('Habit Scheduling Logic', () => {
  describe('isHabitDueOnDate', () => {
    const baseHabit: Habit = {
      id: '1',
      user_id: 'user-1',
      category_id: null,
      name: 'Test Habit',
      description: null,
      type: 'yes_no',
      target_value: null,
      target_unit: null,
      schedule_type: 'daily',
      schedule_config: {},
      is_active: true,
      carry_over: false,
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    };

    describe('Daily schedule', () => {
      it('should return true for any date', () => {
        const habit = { ...baseHabit, schedule_type: 'daily' as const };
        expect(isHabitDueOnDate(habit, new Date('2024-01-15'))).toBe(true);
        expect(isHabitDueOnDate(habit, new Date('2024-12-31'))).toBe(true);
        expect(isHabitDueOnDate(habit, new Date('2024-02-29'))).toBe(true); // Leap year
      });

      it('does not show a habit before it was created', () => {
        const habit = { ...baseHabit, created_at: '2024-01-20T08:00:00Z' };
        expect(isHabitDueOnDate(habit, new Date('2024-01-19'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-20'))).toBe(true);
      });
    });

    describe('Specific days schedule', () => {
      it('should return true for Monday, Wednesday, Friday', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'specific_days' as const,
          schedule_config: { days: [1, 3, 5] }, // Mon, Wed, Fri
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-15'))).toBe(true); // Monday
        expect(isHabitDueOnDate(habit, new Date('2024-01-17'))).toBe(true); // Wednesday
        expect(isHabitDueOnDate(habit, new Date('2024-01-19'))).toBe(true); // Friday
      });

      it('should return false for Tuesday, Thursday, Saturday, Sunday', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'specific_days' as const,
          schedule_config: { days: [1, 3, 5] }, // Mon, Wed, Fri
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-16'))).toBe(false); // Tuesday
        expect(isHabitDueOnDate(habit, new Date('2024-01-18'))).toBe(false); // Thursday
        expect(isHabitDueOnDate(habit, new Date('2024-01-20'))).toBe(false); // Saturday
        expect(isHabitDueOnDate(habit, new Date('2024-01-21'))).toBe(false); // Sunday
      });

      it('should handle weekend-only schedule', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'specific_days' as const,
          schedule_config: { days: [0, 6] }, // Sunday, Saturday
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-20'))).toBe(true); // Saturday
        expect(isHabitDueOnDate(habit, new Date('2024-01-21'))).toBe(true); // Sunday
        expect(isHabitDueOnDate(habit, new Date('2024-01-22'))).toBe(false); // Monday
      });
    });

    describe('Times per week schedule', () => {
      it('keeps weekly quotas out of every daily denominator', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'times_per_week' as const,
          schedule_config: { times: 3 },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-15'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-16'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-17'))).toBe(false);
      });
    });

    describe('Every X days schedule', () => {
      it('should return true on the exact interval days', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'every_x_days' as const,
          schedule_config: { interval: 7, start_date: '2024-01-01' },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-01'))).toBe(true); // Day 0
        expect(isHabitDueOnDate(habit, new Date('2024-01-08'))).toBe(true); // Day 7
        expect(isHabitDueOnDate(habit, new Date('2024-01-15'))).toBe(true); // Day 14
        expect(isHabitDueOnDate(habit, new Date('2024-01-22'))).toBe(true); // Day 21
      });

      it('should return false on non-interval days', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'every_x_days' as const,
          schedule_config: { interval: 7, start_date: '2024-01-01' },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-02'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-07'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-09'))).toBe(false);
      });

      it('should handle every 3 days correctly', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'every_x_days' as const,
          schedule_config: { interval: 3, start_date: '2024-01-01' },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-01'))).toBe(true); // Day 0
        expect(isHabitDueOnDate(habit, new Date('2024-01-04'))).toBe(true); // Day 3
        expect(isHabitDueOnDate(habit, new Date('2024-01-07'))).toBe(true); // Day 6
        expect(isHabitDueOnDate(habit, new Date('2024-01-10'))).toBe(true); // Day 9
        expect(isHabitDueOnDate(habit, new Date('2024-01-02'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-05'))).toBe(false);
      });

      it('should handle month boundary correctly', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'every_x_days' as const,
          schedule_config: { interval: 7, start_date: '2024-01-29' },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-29'))).toBe(true); // Start
        expect(isHabitDueOnDate(habit, new Date('2024-02-05'))).toBe(true); // 7 days later (crosses month)
        expect(isHabitDueOnDate(habit, new Date('2024-02-12'))).toBe(true); // 14 days later
      });

      it('should handle dates before start_date', () => {
        const habit = {
          ...baseHabit,
          schedule_type: 'every_x_days' as const,
          schedule_config: { interval: 7, start_date: '2024-01-15' },
        };

        expect(isHabitDueOnDate(habit, new Date('2024-01-14'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-10'))).toBe(false);
        expect(isHabitDueOnDate(habit, new Date('2024-01-01'))).toBe(false);
      });
    });

    describe('Edge cases', () => {
      it('should handle habit created today being due today', () => {
        const today = new Date();
        const habit = { ...baseHabit, schedule_type: 'daily' as const };
        expect(isHabitDueOnDate(habit, today)).toBe(true);
      });

      it('should handle timezone edge cases (using UTC)', () => {
        const habit = { ...baseHabit, schedule_type: 'daily' as const };
        const date = new Date('2024-01-15T23:59:59Z');
        expect(isHabitDueOnDate(habit, date)).toBe(true);
      });
    });
  });

  describe('getHabitsDueOnDate', () => {
    const habits: Habit[] = [
      {
        id: '1',
        user_id: 'user-1',
        category_id: null,
        name: 'Daily Habit',
        description: null,
        type: 'yes_no',
        target_value: null,
        target_unit: null,
        schedule_type: 'daily',
        schedule_config: {},
        is_active: true,
        carry_over: false,
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
      {
        id: '2',
        user_id: 'user-1',
        category_id: null,
        name: 'Weekday Habit',
        description: null,
        type: 'count',
        target_value: 8,
        target_unit: 'glasses',
        schedule_type: 'specific_days',
        schedule_config: { days: [1, 2, 3, 4, 5] }, // Mon-Fri
        is_active: true,
        carry_over: false,
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
      {
        id: '3',
        user_id: 'user-1',
        category_id: null,
        name: 'Every 3 Days',
        description: null,
        type: 'timed',
        target_value: 1800,
        target_unit: 'seconds',
        schedule_type: 'every_x_days',
        schedule_config: { interval: 3, start_date: '2024-01-01' },
        is_active: true,
        carry_over: false,
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
    ];

    it('should return all habits due on a Monday', () => {
      const monday = new Date('2024-01-15'); // Monday
      const dueHabits = getHabitsDueOnDate(habits, monday);
      expect(dueHabits).toHaveLength(2); // Daily + Weekday
      expect(dueHabits.map((h: Habit) => h.id)).toContain('1');
      expect(dueHabits.map((h: Habit) => h.id)).toContain('2');
    });

    it('should return only daily habit on Sunday', () => {
      const sunday = new Date('2024-01-21'); // Sunday
      const dueHabits = getHabitsDueOnDate(habits, sunday);
      expect(dueHabits).toHaveLength(1);
      expect(dueHabits[0].id).toBe('1');
    });

    it('should return all habits when interval aligns', () => {
      const alignedDate = new Date('2024-01-22'); // Monday + 21 days from start (divisible by 3)
      const dueHabits = getHabitsDueOnDate(habits, alignedDate);
      expect(dueHabits).toHaveLength(3); // All three
    });

    it('should return empty array when no habits due', () => {
      const emptyHabits: Habit[] = [];
      const dueHabits = getHabitsDueOnDate(emptyHabits, new Date('2024-01-15'));
      expect(dueHabits).toEqual([]);
    });
  });

  describe('calculateCompletionPercentage', () => {
    const dailyHabit: Habit = {
      id: '1',
      user_id: 'user-1',
      category_id: null,
      name: 'Daily Habit',
      description: null,
      type: 'yes_no',
      target_value: null,
      target_unit: null,
      schedule_type: 'daily',
      schedule_config: {},
      is_active: true,
      carry_over: false,
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    };

    const weeklyHabit: Habit = {
      id: '2',
      user_id: 'user-1',
      category_id: null,
      name: 'Weekly Habit',
      description: null,
      type: 'count',
      target_value: 8,
      target_unit: 'times',
      schedule_type: 'times_per_week',
      schedule_config: { times: 3 },
      is_active: true,
      carry_over: false,
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    };

    it('should return 100 when all habits are completed', () => {
      const habits = [dailyHabit];
      const completions: HabitCompletion[] = [
        {
          id: 'c1',
          habit_id: '1',
          completed_date: '2024-01-15',
          completed: true,
          value: null,
          input_text: null,
          input_image_url: null,
          completed_late: false,
          created_at: '2024-01-15T12:00:00Z',
        },
      ];
      const percentage = calculateCompletionPercentage(
        habits,
        completions,
        new Date('2024-01-15')
      );
      expect(percentage).toBe(100);
    });

    it('should return 0 when no habits are completed', () => {
      const habits = [dailyHabit];
      const completions: HabitCompletion[] = [];
      const percentage = calculateCompletionPercentage(
        habits,
        completions,
        new Date('2024-01-15')
      );
      expect(percentage).toBe(0);
    });

    it('should return 50 when half of habits are completed', () => {
      const habits = [dailyHabit, { ...dailyHabit, id: '2', name: 'Another' }];
      const completions: HabitCompletion[] = [
        {
          id: 'c1',
          habit_id: '1',
          completed_date: '2024-01-15',
          completed: true,
          value: null,
          input_text: null,
          input_image_url: null,
          completed_late: false,
          created_at: '2024-01-15T12:00:00Z',
        },
      ];
      const percentage = calculateCompletionPercentage(
        habits,
        completions,
        new Date('2024-01-15')
      );
      expect(percentage).toBe(50);
    });

    it('should return 5 out of 7 from the habits due on that day', () => {
      const habits = Array.from({ length: 7 }, (_, index) => ({
        ...dailyHabit,
        id: `habit-${index + 1}`,
      }));
      const completions = habits.slice(0, 5).map((habit, index) => ({
        id: `completion-${index + 1}`,
        habit_id: habit.id,
        completed_date: '2024-01-15',
        completed: true,
        value: null,
        input_text: null,
        input_image_url: null,
        completed_late: false,
        created_at: '2024-01-15T12:00:00Z',
      }));

      expect(
        calculateCompletionPercentage(
          habits,
          completions,
          new Date('2024-01-15')
        )
      ).toBeCloseTo(71.43, 2);
    });

    it('excludes a times_per_week habit from a calendar day denominator', () => {
      const habits = [weeklyHabit];
      const monday = new Date('2024-01-15'); // ISO week start

      // 2 of 3 completions done in the week
      const completions: HabitCompletion[] = [
        {
          id: 'c1',
          habit_id: '2',
          completed_date: '2024-01-15',
          completed: true,
          value: 8,
          input_text: null,
          input_image_url: null,
          completed_late: false,
          created_at: '2024-01-15T12:00:00Z',
        },
        {
          id: 'c2',
          habit_id: '2',
          completed_date: '2024-01-16',
          completed: true,
          value: 8,
          input_text: null,
          input_image_url: null,
          completed_late: false,
          created_at: '2024-01-16T12:00:00Z',
        },
      ];

      const percentage = calculateCompletionPercentage(
        habits,
        completions,
        monday
      );
      expect(percentage).toBeNull();
    });

    it('should return null when no habits are due on date', () => {
      const weekdayHabit: Habit = {
        ...dailyHabit,
        schedule_type: 'specific_days',
        schedule_config: { days: [1, 2, 3, 4, 5] }, // Mon-Fri
      };
      const sunday = new Date('2024-01-21'); // Sunday

      const percentage = calculateCompletionPercentage(
        [weekdayHabit],
        [],
        sunday
      );
      expect(percentage).toBeNull();
    });

    it('keeps a mid-week-created weekly quota out of daily progress', () => {
      const wednesday = new Date('2024-01-17'); // Wednesday
      const habitCreatedWednesday: Habit = {
        ...weeklyHabit,
        created_at: '2024-01-17T00:00:00Z',
      };

      // 1 completion on Wednesday (habit just created)
      const completions: HabitCompletion[] = [
        {
          id: 'c1',
          habit_id: '2',
          completed_date: '2024-01-17',
          completed: true,
          value: 8,
          input_text: null,
          input_image_url: null,
          completed_late: false,
          created_at: '2024-01-17T12:00:00Z',
        },
      ];

      const percentage = calculateCompletionPercentage(
        [habitCreatedWednesday],
        completions,
        wednesday
      );
      expect(percentage).toBeNull();
    });
  });
});

describe('break days', () => {
  const daily: Habit = { id: 'b', user_id: 'user-1', category_id: null, name: 'Read', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
  const breaks = new Set(['2026-08-10']);

  it('habit not due on a break day', () => {
    expect(isHabitDueOnDateForKey(daily, '2026-08-10', 'UTC', breaks)).toBe(false);
    expect(isHabitDueOnDateForKey(daily, '2026-08-11', 'UTC', breaks)).toBe(true);
    expect(getHabitsDueOnDateForKey([daily], '2026-08-10', 'UTC', breaks)).toEqual([]);
  });

  it('logging still available on a break day', () => {
    expect(isHabitAvailableOnDate(daily, '2026-08-10', 'UTC')).toBe(true);
  });
});
