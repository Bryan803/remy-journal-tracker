import { timeFromMinutes } from './time';

/** Pixels per hour on the planner timeline. Must match HOUR_HEIGHT in PlannerSchedule.tsx / planner.css. */
export const PLANNER_HOUR_HEIGHT = 64;
const DAY_MINUTES = 1440;
const SNAP_MINUTES = 15;

/**
 * Snap a pixel offset along a time axis to a start-of-day minute, clamped to the day
 * and rounded down to the nearest 15 minutes. Shared by pointer-drag creation and drop.
 */
export function snapMinutesFromOffset(pixels: number, hourHeight = PLANNER_HOUR_HEIGHT) {
  const minutes = Math.floor((pixels / hourHeight) * (60 / SNAP_MINUTES)) * SNAP_MINUTES;
  return Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, minutes));
}

export interface DropRect {
  top: number;
  left: number;
}

/**
 * Resolve a drop pointer position over a day column's time grid into a snapped start time.
 * `orientation` decides which axis carries time: vertical uses Y, horizontal uses X.
 */
export function dropTimeFromPointer(
  { clientX, clientY }: { clientX: number; clientY: number },
  rect: DropRect,
  orientation: 'vertical' | 'horizontal',
  hourHeight = PLANNER_HOUR_HEIGHT,
) {
  const pixels = orientation === 'vertical' ? clientY - rect.top : clientX - rect.left;
  const minutes = snapMinutesFromOffset(pixels, hourHeight);
  return { minutes, startTime: timeFromMinutes(minutes) };
}

/** Snap a pointer *delta* (drag distance) to a whole number of 15-minute steps. */
export function snapDeltaMinutes(deltaPixels: number, hourHeight = PLANNER_HOUR_HEIGHT) {
  return Math.round((deltaPixels / hourHeight) * (60 / SNAP_MINUTES)) * SNAP_MINUTES;
}
