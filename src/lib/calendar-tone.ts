export type CalendarDayStatus = 'future' | 'rest' | 'break' | 'complete' | 'progress' | 'low';

interface CalendarTone {
  status: CalendarDayStatus;
  /** 0 is threshold yellow and 1 is the complete green endpoint. */
  tone: number | null;
}

export function getCalendarTone(
  percentage: number | null,
  { isFuture, isToday = false, isBreak = false, failureThreshold = 65 }: { isFuture: boolean; isToday?: boolean; isBreak?: boolean; failureThreshold?: number },
): CalendarTone {
  // Break days (past, today or future) are rest by choice: never scored, never low.
  if (isBreak) return { status: 'break', tone: null };
  if (isFuture) return { status: 'future', tone: null };
  if (percentage === null) return { status: 'rest', tone: null };
  const threshold = Math.min(100, Math.max(0, failureThreshold));
  const value = Math.min(100, Math.max(0, percentage));
  if (!isToday && value < threshold) return { status: 'low', tone: null };
  const tone = value >= 100 ? 1 : threshold >= 100 ? 0 : Math.max(0, (value - threshold) / (100 - threshold));
  return { status: value >= 100 ? 'complete' : 'progress', tone };
}

export function getCalendarStatusLabel(status: CalendarDayStatus, failureThreshold: number): string {
  if (status === 'complete') return 'Complete';
  if (status === 'future') return 'Upcoming';
  if (status === 'rest') return 'No applicable items';
  if (status === 'break') return 'On break';
  if (status === 'low') return `Below ${failureThreshold}% threshold`;
  return 'In progress';
}
