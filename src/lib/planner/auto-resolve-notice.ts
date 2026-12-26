import type { PlannerAutoResolveMove, PlannerAutoResolveStuck } from '@/actions/planner';
import { minutesFromTime } from '@/lib/planner/time';
import type { PlannerBlockException, PlannerOccurrence } from '@/types/planner';

/** An automatic move as the Planner keeps it for this session, with the block's length (for the event-editor note). */
export interface PlannerAutoMove extends PlannerAutoResolveMove {
  durationMinutes: number;
}

/** A block auto-resolve had to leave in place; `durationMinutes` is null when the block is no longer loaded. */
export interface PlannerAutoStuck extends PlannerAutoResolveStuck {
  durationMinutes: number | null;
}

/** What the Planner banner shows after auto-resolve: moves (each undoable), blocks it couldn't move, a failed pass. */
export interface PlannerAutoNotice {
  moves: PlannerAutoMove[];
  stuck: PlannerAutoStuck[];
  /** `label` names what could not be moved; `partial` when some moves went through before the failure. */
  error: { label: string; partial: boolean } | null;
}

/** What restorePlannerBlockException answers when the block no longer is as the undone change left it. */
export const STALE_UNDO_ERROR = 'This block was changed since, so nothing was undone.';

export const EMPTY_AUTO_NOTICE: PlannerAutoNotice = Object.freeze({ moves: [], stuck: [], error: null }) as PlannerAutoNotice;

export function isAutoNoticeEmpty(notice: PlannerAutoNotice) {
  return !notice.moves.length && !notice.stuck.length && !notice.error;
}

/** "A", "A and B", "A, B and C". */
export function joinTitles(titles: readonly string[]) {
  if (titles.length <= 1) return titles[0] ?? '';
  return `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`;
}

/**
 * The banner after another auto-resolve pass: earlier moves that are still undoable stay (a block moved again replaces
 * its old line), the new pass's stuck list and error replace the old ones (it re-judged the same week).
 */
export function mergeAutoNotice(current: PlannerAutoNotice, next: PlannerAutoNotice): PlannerAutoNotice {
  const nextKeys = new Set(next.moves.map((move) => move.occurrenceKey));
  return { moves: [...current.moves.filter((move) => !nextKeys.has(move.occurrenceKey)), ...next.moves], stuck: next.stuck, error: next.error };
}

/** Whether a block's place before its automatic move overlapped the event occurrence (it was moved off that event). */
export function autoMoveClearedEvent(move: PlannerAutoMove, event: PlannerOccurrence) {
  if (event.isAllDay || !event.startTime || move.from.dateKey !== event.dateKey) return false;
  const start = minutesFromTime(move.from.startTime);
  const eventStart = minutesFromTime(event.startTime);
  return start < eventStart + (event.durationMinutes ?? 0) && start + move.durationMinutes > eventStart;
}

/**
 * Names what a failed auto-resolve pass left unmoved, from the loaded week: task and habit blocks from today on that clash
 * with an event and are neither pinned nor moved already. One block gives its title, several a count.
 */
export function unmovedClashLabel(occurrences: readonly PlannerOccurrence[], exceptions: readonly PlannerBlockException[], todayKey: string, movedKeys: ReadonlySet<string>) {
  const pinned = new Set(exceptions.filter((row) => row.keep_in_place).map((row) => `${row.block_id}:${row.original_date}`));
  const byKey = new Map(occurrences.map((item) => [item.occurrenceKey, item]));
  const titles = occurrences.filter((item) => {
    if ((item.kind !== 'task' && item.kind !== 'habit') || item.dateKey < todayKey || movedKeys.has(item.occurrenceKey)) return false;
    if (pinned.has(`${item.sourceId}:${item.occurrenceKey.split(':').at(-1)}`)) return false;
    return (item.conflictsWith ?? []).some((key) => {
      const other = byKey.get(key);
      return other?.kind === 'event' || other?.kind === 'external';
    });
  }).map((item) => item.title);
  if (titles.length === 1) return titles[0];
  return titles.length ? `${titles.length} items` : 'your tasks and habits';
}
