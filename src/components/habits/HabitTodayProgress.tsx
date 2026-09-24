'use client';

import { useState } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { YesNoHabit } from './YesNoHabit';
import { CountHabit } from './CountHabit';
import { TimedHabit } from './TimedHabit';
import { InputHabit } from './InputHabit';
import { TimeHabit } from './TimeHabit';
import { TrackerHabit } from './TrackerHabit';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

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

  let control;
  switch (habit.type) {
    case 'yes_no':
      control = (
        <YesNoHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      ); break;
    case 'count':
      control = (
        <CountHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      ); break;
    case 'timed':
      control = (
        <TimedHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      ); break;
    case 'time':
      control = (
        <TimeHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          onUpdate={update}
        />
      ); break;
    case 'input':
      control = (
        <InputHabit
          habit={habit}
          completion={localCompletion}
          dateKey={dateKey}
          userId={userId}
          onUpdate={update}
        />
      ); break;
    case 'tracker':
      control = <TrackerHabit habit={habit} completion={localCompletion} dateKey={dateKey} onUpdate={update} />;
  }
  return <div className="space-y-2">{control}<HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={localCompletion} onUpdate={update} /></div>;
}
