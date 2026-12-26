'use client';

import type { Habit, HabitCompletion, Category } from '@/types/database';
import { YesNoHabit } from './YesNoHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { InputHabit } from './InputHabit';
import { TimeHabit } from './TimeHabit';
import { TrackerHabit } from './TrackerHabit';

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
  const props = { habit, completion, dateKey };
  let control;
  switch (habit.type) {
    case 'yes_no': control = <YesNoHabit {...props} />; break;
    case 'count': control = <CountHabit {...props} />; break;
    case 'timed': control = <TimedHabit {...props} />; break;
    case 'time': control = <TimeHabit {...props} />; break;
    case 'input': control = <InputHabit {...props} userId={userId} />; break;
    case 'tracker': control = <TrackerHabit {...props} />;
  }
  return <div>{control}</div>;
}
