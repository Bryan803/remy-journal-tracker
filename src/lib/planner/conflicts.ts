import { dayNumber, DAY_MINUTES } from '@/lib/planner/segments';
import { minutesFromTime } from '@/lib/planner/time';
import type { PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

interface Interval {
  kind: PlannerOccurrenceKind;
  start: number;
  end: number;
}

interface PlannerConflictDraft {
  kind: PlannerOccurrenceKind;
  dateKey: string;
  startTime: string;
  durationMinutes: number;
  isAllDay?: boolean;
  isBreakDay?: boolean;
  /** Leave out the occurrence being edited. */
  excludeKey?: string;
  /** Leave out every occurrence of the source being edited (e.g. all occurrences of a recurring event). */
  excludeSourceId?: string;
}

const isEventKind = (kind: PlannerOccurrenceKind) => kind === 'event' || kind === 'external';

/** Absolute minutes for a timed item, or null when it can never conflict (all-day, note, zero length). */
export function intervalOf(item: { kind: PlannerOccurrenceKind; dateKey: string; startTime: string | null; durationMinutes: number | null; isAllDay?: boolean; isBreakDay?: boolean }): Interval | null {
  if (item.isAllDay || item.isBreakDay || item.kind === 'note' || !item.startTime || !item.durationMinutes || item.durationMinutes <= 0) return null;
  const start = dayNumber(item.dateKey) * DAY_MINUTES + minutesFromTime(item.startTime);
  if (!Number.isFinite(start)) return null;
  return { kind: item.kind, start, end: start + item.durationMinutes };
}

/** A conflict needs a real-time overlap (touching is not one) and at least one event on either side. */
function clashes(a: Interval, b: Interval) {
  return (isEventKind(a.kind) || isEventKind(b.kind)) && a.start < b.end && b.start < a.end;
}

function timedIntervals(items: PlannerOccurrence[]) {
  return items
    .flatMap((item) => {
      const interval = intervalOf(item);
      return interval ? [{ item, interval }] : [];
    })
    .sort((a, b) => a.interval.start - b.interval.start || (a.item.occurrenceKey < b.item.occurrenceKey ? -1 : a.item.occurrenceKey > b.item.occurrenceKey ? 1 : 0));
}

/**
 * The occurrenceKeys each item clashes with, in start order. Items without a clash are absent.
 * Events (Remy and external) conflict with any overlapping timed item; tasks and habits only with events.
 */
export function findPlannerConflicts(items: PlannerOccurrence[]): Map<string, string[]> {
  const timed = timedIntervals(items);
  const conflicts = new Map<string, string[]>();
  const add = (key: string, other: string) => {
    const list = conflicts.get(key);
    if (list) list.push(other); else conflicts.set(key, [other]);
  };
  for (let index = 0; index < timed.length; index += 1) {
    const current = timed[index];
    for (let next = index + 1; next < timed.length && timed[next].interval.start < current.interval.end; next += 1) {
      if (!clashes(current.interval, timed[next].interval)) continue;
      add(current.item.occurrenceKey, timed[next].item.occurrenceKey);
      add(timed[next].item.occurrenceKey, current.item.occurrenceKey);
    }
  }
  return conflicts;
}

/** Saved items an unsaved draft would clash with, in start order, so an editor can name them. */
export function findDraftConflicts(draft: PlannerConflictDraft, items: PlannerOccurrence[]): PlannerOccurrence[] {
  const interval = intervalOf(draft);
  if (!interval) return [];
  return timedIntervals(items)
    .filter(({ item }) => item.occurrenceKey !== draft.excludeKey && (draft.excludeSourceId === undefined || item.sourceId !== draft.excludeSourceId))
    .filter((entry) => clashes(interval, entry.interval))
    .map(({ item }) => item);
}
