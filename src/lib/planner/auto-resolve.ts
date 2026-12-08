import { findPlannerConflicts, intervalOf } from '@/lib/planner/conflicts';
import { findNextFreeSlot, type PlannerBusySlot, type PlannerFreeSlot, type PlannerWorkingHours } from '@/lib/planner/free-slots';
import { localPartsFromTimestamp, minutesFromTime } from '@/lib/planner/time';
import type { PlannerOccurrence } from '@/types/planner';

export interface AutoResolvePlanInput {
  /** Every loaded occurrence (events, blocks, notes, external items), fresh from the server. */
  occurrences: PlannerOccurrence[];
  /** occurrenceKeys of block occurrences marked keep-in-place: never moved, still busy. */
  pinnedKeys: ReadonlySet<string>;
  /** occurrenceKeys of done task/habit occurrences (plannerBlockDoneCheck): never moved, still busy. */
  doneKeys?: ReadonlySet<string>;
  /**
   * occurrenceKeys of items the privacy lock hides from the caller: still busy and still clashing, but a private block is
   * never moved and a private event is named only as PLANNER_PRIVATE_BUSY_LABEL.
   */
  privateKeys?: ReadonlySet<string>;
  now: Date;
  /** The profile time zone: decides today and the current clock time. */
  timeZone: string;
  workingHours: PlannerWorkingHours;
  /** Only occurrences starting on these dates (inclusive) are candidates. */
  rangeStart: string;
  rangeEnd: string;
}

/** What a clashing private event is called while the privacy lock is on. */
export const PLANNER_PRIVATE_BUSY_LABEL = 'Busy';

export interface AutoResolvePlannedMove {
  /** Position in processing order, shared with stuck entries. */
  order: number;
  occurrence: PlannerOccurrence;
  /** Always the occurrence's own date: auto-resolve never moves across days. */
  to: PlannerFreeSlot;
  /** Titles of the clashing events, in start order (private ones as PLANNER_PRIVATE_BUSY_LABEL while locked). */
  because: string[];
}

export interface AutoResolveStuck {
  /** Position in processing order, shared with moves. */
  order: number;
  occurrence: PlannerOccurrence;
  because: string[];
}

const isEventKind = (item: PlannerOccurrence) => item.kind === 'event' || item.kind === 'external';

/**
 * Which task/habit block occurrences to move out of the way of events, and where. Candidates start from now onward
 * (today in the profile time zone, or a later date in range), are not pinned, done or private, and overlap an event
 * (Remy or external, private ones included).
 * They are processed in start order; each goes to the earliest free slot on its own date (findNextFreeSlot rules), with
 * blocks already moved counted busy at their new time and free at their old one. A candidate without a slot is stuck
 * and stays busy where it is.
 */
export function planPlannerAutoResolve(input: AutoResolvePlanInput): { moves: AutoResolvePlannedMove[]; stuck: AutoResolveStuck[] } {
  const { occurrences, pinnedKeys, now, timeZone, workingHours, rangeStart, rangeEnd } = input;
  const doneKeys = input.doneKeys ?? new Set<string>();
  const privateKeys = input.privateKeys ?? new Set<string>();
  const stays = (key: string) => pinnedKeys.has(key) || doneKeys.has(key) || privateKeys.has(key);
  const today = localPartsFromTimestamp(now.toISOString(), timeZone);
  const nowMinutes = minutesFromTime(today.time);
  const byKey = new Map(occurrences.map((item) => [item.occurrenceKey, item]));
  const conflicts = findPlannerConflicts(occurrences);

  const candidates = occurrences.flatMap((item) => {
    if ((item.kind !== 'task' && item.kind !== 'habit') || stays(item.occurrenceKey)) return [];
    const interval = intervalOf(item);
    if (!interval || item.dateKey < rangeStart || item.dateKey > rangeEnd || item.dateKey < today.dateKey) return [];
    if (item.dateKey === today.dateKey && minutesFromTime(item.startTime!) < nowMinutes) return [];
    const events = (conflicts.get(item.occurrenceKey) ?? []).flatMap((key) => {
      const other = byKey.get(key);
      return other && isEventKind(other) ? [other] : [];
    });
    if (!events.length) return [];
    const because = [...new Set(events.map((event) => (privateKeys.has(event.occurrenceKey) ? PLANNER_PRIVATE_BUSY_LABEL : event.title)))];
    return [{ item, start: interval.start, because }];
  }).sort((a, b) => a.start - b.start || (a.item.occurrenceKey < b.item.occurrenceKey ? -1 : a.item.occurrenceKey > b.item.occurrenceKey ? 1 : 0));

  const movedKeys = new Set<string>();
  const extraBusy: PlannerBusySlot[] = [];
  const moves: AutoResolvePlannedMove[] = [];
  const stuck: AutoResolveStuck[] = [];
  for (const [order, { item, because }] of candidates.entries()) {
    const slot = findNextFreeSlot({
      dateKey: item.dateKey,
      durationMinutes: item.durationMinutes!,
      items: occurrences.filter((other) => !movedKeys.has(other.occurrenceKey)),
      excludeKey: item.occurrenceKey,
      extraBusy,
      workingHours,
      now,
      timeZone,
    });
    if (!slot) {
      stuck.push({ order, occurrence: item, because });
      continue;
    }
    movedKeys.add(item.occurrenceKey);
    extraBusy.push({ dateKey: slot.dateKey, startTime: slot.startTime, durationMinutes: item.durationMinutes! });
    moves.push({ order, occurrence: item, to: slot, because });
  }
  return { moves, stuck };
}
