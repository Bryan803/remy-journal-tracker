import type { PlannerOccurrence } from '@/types/planner';

function minuteOfDay(time: string | null) {
  if (!time) return 0;
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

/** Assigns stable side-by-side lanes to timed occurrences without changing all-day items. */
export function assignPlannerOverlapLanes(occurrences: PlannerOccurrence[]): PlannerOccurrence[] {
  const output = occurrences.map((item) => ({ ...item }));
  const byDate = new Map<string, PlannerOccurrence[]>();
  output.filter((item) => !item.isAllDay).forEach((item) => byDate.set(item.dateKey, [...(byDate.get(item.dateKey) ?? []), item]));

  for (const items of byDate.values()) {
    items.sort((a, b) => minuteOfDay(a.startTime) - minuteOfDay(b.startTime) || (b.durationMinutes ?? 0) - (a.durationMinutes ?? 0));
    let cluster: PlannerOccurrence[] = [];
    let clusterEnd = -1;
    const finishCluster = () => {
      if (!cluster.length) return;
      const lanes: number[] = [];
      for (const item of cluster) {
        const start = minuteOfDay(item.startTime);
        let lane = lanes.findIndex((end) => end <= start);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = start + (item.durationMinutes ?? 0);
        item.lane = lane;
      }
      for (const item of cluster) {
        item.laneCount = lanes.length;
        item.hasConflict = lanes.length > 1;
      }
      cluster = [];
      clusterEnd = -1;
    };
    for (const item of items) {
      const start = minuteOfDay(item.startTime);
      if (cluster.length && start >= clusterEnd) finishCluster();
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, start + (item.durationMinutes ?? 0));
    }
    finishCluster();
  }
  return output;
}
