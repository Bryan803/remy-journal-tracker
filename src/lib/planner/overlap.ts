import { segmentForDate } from '@/lib/planner/segments';
import type { PlannerOccurrence } from '@/types/planner';

export interface PlannerLayoutOptions {
  /** Pixels per hour on the time axis. */
  hourHeight: number;
  /** Smallest drawn block length in pixels (height when vertical, width when horizontal). */
  minBlockPx: number;
}

export interface PlannerBlockSlot {
  /** First column the block occupies. */
  lane: number;
  /** Columns the block covers, starting at `lane`. */
  laneSpan: number;
  /** Columns in the block's overlap group. */
  laneCount: number;
}

export type PlannerDayLayout = Map<string, PlannerBlockSlot>;

interface Extent {
  key: string;
  start: number;
  end: number;
}

/**
 * Side-by-side columns for the timed items drawn on one day, keyed by occurrenceKey.
 * Packing uses each segment's on-screen extent (real length, or the minimum block length if larger),
 * and each block then widens right across columns that stay free for its whole extent.
 */
export function layoutPlannerDay(items: PlannerOccurrence[], dateKey: string, options: PlannerLayoutOptions): PlannerDayLayout {
  const minMinutes = options.minBlockPx / options.hourHeight * 60;
  const extents: Extent[] = items.flatMap((item) => {
    const segment = segmentForDate(item, dateKey);
    if (!segment) return [];
    return [{ key: item.occurrenceKey, start: segment.start, end: segment.start + Math.max(segment.duration, minMinutes) }];
  });
  extents.sort((a, b) => a.start - b.start || b.end - a.end || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const layout: PlannerDayLayout = new Map();
  let cluster: Extent[][] = [];
  let clusterEnd = -Infinity;
  const finishCluster = () => {
    const laneCount = cluster.length;
    cluster.forEach((column, lane) => {
      for (const extent of column) {
        let laneSpan = 1;
        while (lane + laneSpan < laneCount && !cluster[lane + laneSpan].some((other) => other.start < extent.end && extent.start < other.end)) laneSpan += 1;
        layout.set(extent.key, { lane, laneSpan, laneCount });
      }
    });
    cluster = [];
  };

  for (const extent of extents) {
    if (extent.start >= clusterEnd) finishCluster();
    const column = cluster.find((items) => items[items.length - 1].end <= extent.start);
    if (column) column.push(extent); else cluster.push([extent]);
    clusterEnd = Math.max(clusterEnd, extent.end);
  }
  finishCluster();
  return layout;
}
