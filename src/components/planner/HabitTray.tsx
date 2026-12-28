'use client';

import { useState } from 'react';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import {
  isHabitAvailableOnDate,
  weeklyQuotaOf,
} from '@/lib/habits/schedule-rules';
import type { PlannerWeekData } from '@/types/planner';

type DragHabit = {
  sourceType: 'habit';
  sourceId: string;
  title: string;
  weeklyQuota?: number;
};

export function HabitTray({
  data,
  todayKey,
  onSchedule,
  onDragItem,
  inRail = false,
}: {
  data: PlannerWeekData;
  todayKey: string;
  onSchedule: (id: string, title: string, weeklyQuota?: number) => void;
  inRail?: boolean;
  onDragItem?: (item: DragHabit) => void;
}) {
  const [search, setSearch] = useState('');
  const matches = data.dueHabits.filter((habit) =>
    habit.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );
  const due = (habit: PlannerWeekData['dueHabits'][number]) =>
    habit.isDue ??
    isHabitAvailableOnDate(habit, data.selectedDateKey, data.timeZone);
  const groups = [
    {
      title:
        data.selectedDateKey === todayKey
          ? 'Due today'
          : `Due ${formatCalendarDateKey(data.selectedDateKey, { weekday: 'short', month: 'short', day: 'numeric' })}`,
      habits: matches.filter(due),
    },
    { title: 'All habits', habits: matches.filter((habit) => !due(habit)) },
  ];
  return (
    <div className="mt-2 space-y-3">
      <label className="block text-xs font-semibold">
        Search habits
        <input
          type="search"
          placeholder="Search habits"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="planner-input mt-1 min-h-11 w-full"
        />
      </label>
      {!matches.length ? (
        <p className="py-2 text-xs text-[var(--muted-foreground)]">
          {data.dueHabits.length
            ? 'No habits match your search.'
            : 'No active habits to plan.'}
        </p>
      ) : (
        <div className={inRail ? 'max-h-96 space-y-3 overflow-y-auto' : 'space-y-3'}>
          {groups.map(({ title, habits }) => (
            <section key={title} aria-label={title}>
              <h4 className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">
                {title}
              </h4>
              {!habits.length && (
                <p className="text-xs text-[var(--muted-foreground)]">
                  {title === 'All habits'
                    ? 'No other habits.'
                    : 'No habits due.'}
                </p>
              )}
              <div className="space-y-2">
                {habits.map((habit) => {
                  const weeklyQuota =
                    habit.schedule_type === 'times_per_week'
                      ? weeklyQuotaOf(habit)
                      : undefined;
                  return (
                    <div
                      key={habit.id}
                      draggable={Boolean(onDragItem)}
                      onDragStart={
                        onDragItem
                          ? (event) => {
                              onDragItem({
                                sourceType: 'habit',
                                sourceId: habit.id,
                                title: habit.name,
                                weeklyQuota,
                              });
                              if (event.dataTransfer) {
                                event.dataTransfer.effectAllowed = 'copy';
                                event.dataTransfer.setData(
                                  'text/plain',
                                  habit.name
                                );
                              }
                            }
                          : undefined
                      }
                      className="flex items-center gap-2 rounded-lg bg-[var(--secondary)] p-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-xs font-medium">
                          {habit.name}
                        </p>
                        {habit.isPlanned && (
                          <span className="text-xs text-[var(--muted-foreground)]">
                            Planned
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onSchedule(habit.id, habit.name, weeklyQuota)
                        }
                        className="planner-rail-action min-h-11 min-w-11 rounded-lg px-2 text-xs font-semibold text-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                      >
                        Plan
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
