'use client';

import { useRouter } from 'next/navigation';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { YesNoHabit } from './YesNoHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { InputHabit } from './InputHabit';
import { TimeHabit } from './TimeHabit';

type HabitWithCategory = Habit & { categories?: Category | null };

interface HabitTodayProgressProps {
  habit: HabitWithCategory;
  completion: HabitCompletion | null;
  dateKey: string;
  userId: string;
}

export function HabitTodayProgress({
  habit,
  completion,
  dateKey,
  userId,
}: HabitTodayProgressProps) {
  const router = useRouter();
  const refresh = () => router.refresh();

  switch (habit.type) {
    case 'yes_no':
      return (
        <YesNoHabit
          habit={habit}
          completion={completion}
          dateKey={dateKey}
          onUpdate={refresh}
        />
      );
    case 'count':
      return (
        <CountHabit
          habit={habit}
          completion={completion}
          dateKey={dateKey}
          onUpdate={refresh}
        />
      );
    case 'timed':
      return (
        <TimedHabit
          habit={habit}
          completion={completion}
          dateKey={dateKey}
          onUpdate={refresh}
        />
      );
    case 'time':
      return (
        <TimeHabit
          habit={habit}
          completion={completion}
          dateKey={dateKey}
          onUpdate={refresh}
        />
      );
    case 'input':
      return (
        <InputHabit
          habit={habit}
          completion={completion}
          dateKey={dateKey}
          userId={userId}
          onUpdate={refresh}
        />
      );
  }
}
