export function clockTimeToMinutes(value?: string | null): number | null {
  const match = value?.match(/^(\d{2}):(\d{2})/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function describeTimeAgainstTarget(
  completedTime?: string | null,
  targetTime?: string | null
): string | null {
  const completed = clockTimeToMinutes(completedTime);
  const target = clockTimeToMinutes(targetTime);
  if (completed === null || target === null) return null;

  const difference = completed - target;
  if (difference === 0) return 'right on target';

  return `${Math.abs(difference)} min ${
    difference < 0 ? 'before' : 'after'
  } target`;
}
