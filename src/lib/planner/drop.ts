import { timeFromMinutes } from './time';

const DAY_MINUTES = 1440;
/** Planner times move in 5-minute steps: drag, drop and drag-to-create all land on these marks. */
export const PLANNER_SNAP_MINUTES = 5;

/**
 * Snap a pixel offset along a time axis to a start-of-day minute, clamped to the day
 * and rounded down to the nearest 5 minutes. Shared by pointer-drag creation and drop.
 * `hourHeight` is the current zoom's pixels per hour.
 */
export function snapMinutesFromOffset(pixels: number, hourHeight: number) {
  const minutes = Math.floor((pixels / hourHeight) * (60 / PLANNER_SNAP_MINUTES)) * PLANNER_SNAP_MINUTES;
  return Math.max(0, Math.min(DAY_MINUTES - PLANNER_SNAP_MINUTES, minutes));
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
  hourHeight: number,
) {
  const pixels = orientation === 'vertical' ? clientY - rect.top : clientX - rect.left;
  const minutes = snapMinutesFromOffset(pixels, hourHeight);
  return { minutes, startTime: timeFromMinutes(minutes) };
}

/** Snap a pointer *delta* (drag distance) to a whole number of 5-minute steps. */
export function snapDeltaMinutes(deltaPixels: number, hourHeight: number) {
  return Math.round((deltaPixels / hourHeight) * (60 / PLANNER_SNAP_MINUTES)) * PLANNER_SNAP_MINUTES;
}

/** Clamp and round a block start to a 5-minute mark inside the day. */
export function snapStartMinutes(minutes: number) {
  return Math.max(0, Math.min(DAY_MINUTES - PLANNER_SNAP_MINUTES, Math.round(minutes / PLANNER_SNAP_MINUTES) * PLANNER_SNAP_MINUTES));
}
