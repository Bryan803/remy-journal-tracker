'use client';

import { useState } from 'react';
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
  const [localCompletion, setLocalCompletion] = useState(completion);
  const update = (next?: HabitCompletion) => next && setLocalCompletion(next);

  switch (habit.type) {
    case 'yes_no':
      return (
        <YesNoHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      );
    case 'count':
      return (
        <CountHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      );
    case 'timed':
      return (
        <TimedHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      );
    case 'time':
      return (
        <TimeHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      );
    case 'input':
      return (
        <InputHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          userId={userId}
          onUpdate={update}
        />
      );
    case 'tracker':
      return <TrackerHabit habit={habit} completion={localCompletion} dateKey={dateKey} onUpdate={update} />;
  }
}
