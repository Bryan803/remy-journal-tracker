export type PlannerZoom = 'compact' | 'normal' | 'zoomed';

/** Pixels per hour on the planner time axis at each zoom level. */
export const PLANNER_ZOOM_HOUR_HEIGHT: Record<PlannerZoom, number> = { compact: 40, normal: 64, zoomed: 128 };
export const PLANNER_ZOOM_LABELS: Record<PlannerZoom, string> = { compact: 'Compact', normal: 'Normal', zoomed: 'Zoomed in' };
export const PLANNER_ZOOM_LEVELS = ['compact', 'normal', 'zoomed'] as const satisfies readonly PlannerZoom[];
export const DEFAULT_PLANNER_ZOOM: PlannerZoom = 'normal';
export const DEFAULT_PLANNER_HOUR_HEIGHT = PLANNER_ZOOM_HOUR_HEIGHT[DEFAULT_PLANNER_ZOOM];
export const PLANNER_ZOOM_STORAGE_KEY = 'remy-planner-zoom';

export function parsePlannerZoom(value: string | null | undefined): PlannerZoom {
  return PLANNER_ZOOM_LEVELS.find((level) => level === value) ?? DEFAULT_PLANNER_ZOOM;
}

/** Scroll offset that keeps the same time at the leading edge of the viewport when the hour height changes. */
export function rescaleScrollOffset(offset: number, fromHourHeight: number, toHourHeight: number) {
  return offset / fromHourHeight * toHourHeight;
}
