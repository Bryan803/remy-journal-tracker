'use client';

import { useState, useCallback } from 'react';
import Calendar from 'react-calendar';
import { useRouter } from 'next/navigation';
import { format, startOfMonth, endOfMonth, subDays, addDays } from 'date-fns';
import { calculateCompletionPercentage } from '@/lib/habits/scheduling';
import './calendar.css';
import type { Habit, HabitCompletion } from '@/types/database';

interface HabitCalendarProps {
  habits: Habit[];
  initialCompletions: HabitCompletion[];
  onFetchCompletions: (
    startDate: Date,
    endDate: Date
  ) => Promise<HabitCompletion[]>;
}

type CalendarValue = Date | [Date | null, Date | null] | null;

export function HabitCalendar({
  habits,
  initialCompletions,
  onFetchCompletions,
}: HabitCalendarProps) {
  const router = useRouter();
  const [activeDate, setActiveDate] = useState(new Date());
  const [completions, setCompletions] =
    useState<HabitCompletion[]>(initialCompletions);
  const [isLoading, setIsLoading] = useState(false);

  const fetchMonthCompletions = useCallback(
    async (date: Date) => {
      setIsLoading(true);
      try {
        const start = subDays(startOfMonth(date), 7);
        const end = addDays(endOfMonth(date), 7);
        const newCompletions = await onFetchCompletions(start, end);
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
      const dateStr = format(value, 'yyyy-MM-dd');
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

    const percentage = calculateCompletionPercentage(habits, completions, date);
    const baseClasses = 'relative transition-colors duration-200';

    if (percentage === null) {
      return baseClasses;
    }

    if (percentage === 100) {
      return `${baseClasses} !bg-green-500 !text-white hover:!bg-green-600`;
    }
    if (percentage >= 75) {
      return `${baseClasses} !bg-lime-500 !text-white hover:!bg-lime-600`;
    }
    if (percentage >= 50) {
      return `${baseClasses} !bg-yellow-500 !text-gray-900 hover:!bg-yellow-600`;
    }
    if (percentage >= 25) {
      return `${baseClasses} !bg-orange-500 !text-white hover:!bg-orange-600`;
    }
    if (percentage > 0) {
      return `${baseClasses} !bg-red-500 !text-white hover:!bg-red-600`;
    }
    return `${baseClasses} !bg-gray-500 !text-white hover:!bg-gray-600`;
  };

  const getTileContent = ({ date, view }: { date: Date; view: string }) => {
    if (view !== 'month') return null;

    const today = new Date();
    const isToday = format(date, 'yyyy-MM-dd') === format(today, 'yyyy-MM-dd');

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
      <div className="mt-4 flex flex-wrap gap-3 justify-center text-xs">
        <LegendItem color="bg-green-500" label="100%" />
        <LegendItem color="bg-lime-500" label="75%+" />
        <LegendItem color="bg-yellow-500" label="50%+" />
        <LegendItem color="bg-orange-500" label="25%+" />
        <LegendItem color="bg-red-500" label="<25%" />
        <LegendItem color="bg-gray-500" label="0%" />
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className={`w-3 h-3 rounded ${color}`} />
      <span className="text-gray-600 dark:text-gray-400">{label}</span>
    </div>
  );
}
