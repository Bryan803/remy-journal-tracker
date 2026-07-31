export const COMPLETION_COLORS = {
  FULL: '#22c55e',
  HIGH: '#84cc16',
  MEDIUM: '#eab308',
  LOW: '#f97316',
  MINIMAL: '#ef4444',
  NONE: '#6b7280',
} as const;

export function getCompletionColor(percentage: number | null): string | null {
  if (percentage === null) {
    return null;
  }

  if (percentage === 100) {
    return COMPLETION_COLORS.FULL;
  }
  if (percentage >= 75) {
    return COMPLETION_COLORS.HIGH;
  }
  if (percentage >= 50) {
    return COMPLETION_COLORS.MEDIUM;
  }
  if (percentage >= 25) {
    return COMPLETION_COLORS.LOW;
  }
  if (percentage > 0) {
    return COMPLETION_COLORS.MINIMAL;
  }
  return COMPLETION_COLORS.NONE;
}

export function getCompletionColorClass(percentage: number | null): string {
  if (percentage === null) {
    return '';
  }

  if (percentage === 100) {
    return 'bg-green-500';
  }
  if (percentage >= 75) {
    return 'bg-lime-500';
  }
  if (percentage >= 50) {
    return 'bg-yellow-500';
  }
  if (percentage >= 25) {
    return 'bg-orange-500';
  }
  if (percentage > 0) {
    return 'bg-red-500';
  }
  return 'bg-gray-500';
}
