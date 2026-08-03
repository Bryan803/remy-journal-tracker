'use client';

import { useState, useCallback } from 'react';
import Calendar from 'react-calendar';
import { useRouter } from 'next/navigation';
import { calculateCompletionPercentage } from '@/lib/habits/scheduling';
import { addCalendarDays, dateKeyFromCalendarTile, endOfCalendarMonth, startOfCalendarMonth } from '@/lib/calendar-date';
import './calendar.css';
import type { Habit, HabitCompletion } from '@/types/database';

interface HabitCalendarProps {
  habits: Habit[];
  initialCompletions: HabitCompletion[];
  onFetchCompletions: (
    startDateKey: string,
    endDateKey: string
  ) => Promise<HabitCompletion[]>;
  timeZone: string;
  todayKey: string;
  failureThreshold?: number;
}

type CalendarValue = Date | [Date | null, Date | null] | null;
export type CalendarDayStatus = 'future' | 'rest' | 'complete' | 'progress' | 'low';

export function getCalendarDayStatus(
  percentage: number | null,
  isFuture: boolean,
  isToday = false,
  failureThreshold = 65
): CalendarDayStatus {
  if (isFuture) return 'future';
  if (percentage === null) return 'rest';
  if (percentage === 100) return 'complete';
  if (isToday) return 'progress';
  if (percentage < failureThreshold) return 'low';
  return 'progress';
}

export function HabitCalendar({
  habits,
  initialCompletions,
  onFetchCompletions,
  timeZone,
  todayKey,
  failureThreshold = 65,
}: HabitCalendarProps) {
  const router = useRouter();
  const [activeDate, setActiveDate] = useState(() => new Date(`${todayKey}T00:00:00`));
  const [completions, setCompletions] =
    useState<HabitCompletion[]>(initialCompletions);
  const [isLoading, setIsLoading] = useState(false);
  const progressLegend =
    failureThreshold === 100
      ? 'Today in progress'
      : `In progress / ${failureThreshold}–99%`;

  const fetchMonthCompletions = useCallback(
    async (date: Date) => {
      setIsLoading(true);
      try {
        const dateKey = dateKeyFromCalendarTile(date);
        const startKey = addCalendarDays(startOfCalendarMonth(dateKey), -7);
        const endKey = addCalendarDays(endOfCalendarMonth(dateKey), 7);
        const newCompletions = await onFetchCompletions(startKey, endKey);
        setCompletions(newCompletions);
      } catch (error) {
        console.error('Failed to fetch completions:', error);
      } finally {
        setIsLoading(false);
      }
    },
    [onFetchCompletions]
  );

  const handleDateClick = (value: CalendarValue) => {
    if (value instanceof Date) {
      const dateStr = dateKeyFromCalendarTile(value);
      router.push(`/day/${dateStr}`);
    }
  };

  const handleActiveStartDateChange = ({
    activeStartDate,
  }: {
    activeStartDate: Date | null;
  }) => {
    if (activeStartDate) {
      setActiveDate(activeStartDate);
      void fetchMonthCompletions(activeStartDate);
    }
  };

  const getTileClassName = ({ date, view }: { date: Date; view: string }) => {
    if (view !== 'month') return '';

    const dateKey = dateKeyFromCalendarTile(date);
    const percentage = calculateCompletionPercentage(habits, completions, dateKey, timeZone);
    const baseClasses = 'habit-calendar__day';

    const status = getCalendarDayStatus(
      percentage,
      dateKey > todayKey,
      dateKey === todayKey,
      failureThreshold
    );
    return `${baseClasses} habit-calendar__day--${status}`;
  };

  const getTileContent = ({ date, view }: { date: Date; view: string }) => {
    if (view !== 'month') return null;

    const isToday = dateKeyFromCalendarTile(date) === todayKey;

    if (isToday) {
      return (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-8 h-8 rounded-full border-2 border-green-600 dark:border-green-400" />
        </div>
      );
    }

    return null;
  };

  return (
    <div className="habit-calendar" data-testid="habit-calendar">
      <Calendar
        onChange={handleDateClick}
        value={null}
        activeStartDate={activeDate}
        onActiveStartDateChange={handleActiveStartDateChange}
        tileClassName={getTileClassName}
        tileContent={getTileContent}
        locale="en-US"
        minDetail="month"
        maxDetail="month"
        showNeighboringMonth={true}
        calendarType="iso8601"
        className={`w-full border-0 ${isLoading ? 'opacity-70' : ''}`}
      />
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--muted-foreground)]">
        <LegendItem color="bg-[#73a98d]" label="Complete" />
        <LegendItem color="bg-[#e7bf76]" label={progressLegend} />
        <LegendItem color="bg-[#c96862]" label={`Under ${failureThreshold}%`} />
        <LegendItem color="bg-[#d9d4c8]" label="Upcoming" />
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className={`w-3 h-3 rounded ${color}`} />
      <span>{label}</span>
    </div>
  );
}
