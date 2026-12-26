'use client';

import { Select } from '@/components/ui/Select';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import {
  autoResolvePlannerConflicts,
  createPlannerBlock,
  createPlannerCalendar,
  createPlannerEvent,
  deletePlannerBlock,
  deletePlannerCalendar,
  deletePlannerEvent,
  restorePlannerBlockException,
  setPlannerBlockException,
  setPlannerCalendarVisibility,
  startPlannerDayLog,
  switchPlannerDayLogTemplate,
  updatePlannerCalendar,
  updatePlannerBlock,
  updatePlannerEvent,
  type PlannerAutoResolveResult,
  type PlannerBlockExceptionSnapshot,
  type PlannerCalendarInput,
  type PlannerEventInput,
  type PlannerSeriesScope,
} from '@/actions/planner';
import { addCalendarDays, calendarDaysBetween, formatCalendarDateKey } from '@/lib/calendar-date';
import { breakAwareDaysLate } from '@/lib/breaks';
import { weeklyQuotaOf } from '@/lib/habits/schedule-rules';
import { REMINDER_CHOICES } from '@/lib/planner/reminder-choices';
import { planBlockSave, type BlockEditScope } from '@/lib/planner/block-editor';
import { autoMoveClearedEvent, EMPTY_AUTO_NOTICE, joinTitles, mergeAutoNotice, STALE_UNDO_ERROR, unmovedClashLabel, type PlannerAutoMove, type PlannerAutoNotice, type PlannerAutoStuck } from '@/lib/planner/auto-resolve-notice';
import { plannerBlockDoneCheck, plannerHabitCompletionKey } from '@/lib/planner/block-status';
import { findDraftConflicts } from '@/lib/planner/conflicts';
import { DEFAULT_PLANNER_WORKING_HOURS, type PlannerWorkingHours } from '@/lib/planner/free-slots';
import { validateDurationMinutes } from '@/lib/planner/validation';
import { PLANNER_ZOOM_HOUR_HEIGHT, PLANNER_ZOOM_LABELS, PLANNER_ZOOM_LEVELS } from '@/lib/planner/zoom';
import { Button, Modal, ModalFooter, ConfirmModal, buttonClass } from '@/components/ui';
import { DateChips } from '@/components/ui/DateChips';
import { FloatingLayer } from '@/components/ui/FloatingLayer';
import { MoreIcon } from '@/components/layout/navIcons';
import { useDayRollover } from '@/components/layout/useDayRollover';
import type {
  PlannerBlock,
  PlannerBlockException,
  PlannerCalendar,
  PlannerDayLog,
  PlannerLogField,
  PlannerLogValue,
  PlannerOccurrence,
  PlannerRecurrenceRule,
  PlannerReminderCue,
  PlannerWeekData,
} from '@/types/planner';
import { AutoResolveBanner, type PlannerAutoNoticePart } from './AutoResolveBanner';
import { HabitBlockControl, TaskBlockControl } from './BlockControls';
import { BlockConflictPanel, EventConflictPanel, originalDateOf, plannerDayPhrase, plannerDayWord, plannerTimeRange, type PlannerConflictHandler, type PlannerSlotSearch } from './ConflictPanel';
import { dropDayLogDraft, editDayLogDraft, getDayLogDraft, saveDayLogDraft, subscribeDayLogDrafts, type DayLogDraft } from './dayLogDrafts';
import { PlannerUndoToast, type PlannerToastState } from './PlannerUndoToast';
import { PlannerSchedule } from './PlannerSchedule';
import { ReminderCueStrip } from './ReminderCueStrip';
import { usePlannerZoom } from './usePlannerZoom';

type Orientation = 'vertical' | 'horizontal';
type PlannerView = 'day' | 'week';
type ToolPanel = 'calendars' | 'tray' | 'log' | null;

interface PlannerWorkspaceProps {
  initialData: PlannerWeekData;
  reminderCues: PlannerReminderCue[];
  todayKey: string;
  initialOrientation: Orientation;
  initialView: PlannerView;
  /** The user's daily working window, used to find free slots when resolving a clash. */
  workingHours?: PlannerWorkingHours;
  /** The user's opt-in auto-resolve setting: move tasks and habits out of the way of events on load and after event saves. */
  autoResolve?: boolean;
}

/** What Undo needs to put a block's day back, and the toast copy for either outcome. */
interface PlannerUndo {
  blockId: string;
  originalDate: string;
  occurrenceKey: string;
  previous: PlannerBlockExceptionSnapshot | null;
  /** The state the undone write left; Undo goes through only while it is still stored. */
  expected: PlannerBlockExceptionSnapshot | null;
  done: string;
  failed: string;
  /** Undo of an automatic move: also pins the occurrence so auto-resolve leaves it where it is. */
  pin?: boolean;
  /** Runs once the Undo went through. */
  afterUndo?: () => void;
}

/** A block day a write just changed; `originalDate: null` means every day of the block. */
type TouchedBlock = { blockId: string; originalDate: string | null };

const weekdayCodes = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const colorOptions: Array<{ token: PlannerCalendar['color_token']; label: string }> = [
  { token: 'sage', label: 'Sage' }, { token: 'forest', label: 'Forest' },
  { token: 'sky', label: 'Sky' }, { token: 'blue', label: 'Blue' },
  { token: 'violet', label: 'Violet' }, { token: 'rose', label: 'Rose' },
  { token: 'amber', label: 'Amber' }, { token: 'clay', label: 'Clay' },
];

const snapshotOf = (row: PlannerBlockException): PlannerBlockExceptionSnapshot => ({ isSkipped: row.is_skipped, movedDate: row.moved_date, startTime: row.start_time, durationMinutes: row.duration_minutes, keepInPlace: row.keep_in_place });

/** An action's result; a request that never reached the server becomes an error to show instead of a throw. */
async function settled<T>(call: () => Promise<T>) {
  try { return await call(); } catch { return { data: null, error: 'Check your connection and try again.' }; }
}

function dateUrl(pathname: string, dateKey: string, orientation: Orientation, view: PlannerView) {
  return `${pathname}?date=${dateKey}&orientation=${orientation}&view=${view}`;
}

export function PlannerWorkspace({ initialData, reminderCues, todayKey, initialOrientation, initialView, workingHours = DEFAULT_PLANNER_WORKING_HOURS, autoResolve = false }: PlannerWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useDayRollover(todayKey, initialData.timeZone);
  const orientation = initialOrientation;
  const view = initialView;
  const [zoom, setZoom] = usePlannerZoom();
  const [eventEditor, setEventEditor] = useState<{ occurrence?: PlannerOccurrence; dateKey: string; startTime: string; duration: number } | null>(null);
  const [blockEditor, setBlockEditor] = useState<{ sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number; initialDate?: string; initialTime?: string } | null>(null);
  const [blockOccurrence, setBlockOccurrence] = useState<PlannerOccurrence | null>(null);
  const [externalSheet, setExternalSheet] = useState<PlannerOccurrence | null>(null);
  const [calendarManager, setCalendarManager] = useState(false);
  const [toolPanel, setToolPanel] = useState<ToolPanel>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuAnchor = useRef<HTMLButtonElement>(null);
  const [pending, startTransition] = useTransition();
  // Tracks the tray item currently being dragged onto the timeline (Task 20).
  const draggedItem = useRef<{ sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number } | null>(null);
  const handleTimelineDrop = (dateKey: string, startTime: string) => {
    const item = draggedItem.current;
    draggedItem.current = null;
    if (!item) return;
    setBlockEditor({ ...item, initialDate: dateKey, initialTime: startTime });
  };
  // Drag-to-reschedule (Task 21): shift a block/event's start time on its own day and save via the existing actions.
  const handleReschedule = (occurrence: PlannerOccurrence, newStartTime: string) => {
    const originalDate = originalDateOf(occurrence);
    if (occurrence.kind === 'task' || occurrence.kind === 'habit') {
      startTransition(async () => {
        // A drag only changes the time on the shown day, so a day this occurrence was already moved to is kept.
        const result = await settled(() => setPlannerBlockException(occurrence.sourceId, originalDate, { movedDate: occurrence.dateKey === originalDate ? null : occurrence.dateKey, startTime: newStartTime, durationMinutes: occurrence.durationMinutes ?? 30 }));
        if (result.error) { showError(`Couldn’t move ${occurrence.title}. ${result.error}`); return; }
        invalidateUndo({ blockId: occurrence.sourceId, originalDate });
        router.refresh();
      });
    } else if (occurrence.kind === 'event') {
      const event = initialData.events.find((item) => item.id === occurrence.sourceId);
      if (event?.recurrence) {
        // Recurring events must let the user choose this-occurrence / following / series, so open the editor prefilled.
        setEventEditor({ occurrence: { ...occurrence, startTime: newStartTime }, dateKey: occurrence.dateKey, startTime: newStartTime, duration: occurrence.durationMinutes ?? 60 });
        return;
      }
      if (!event) return;
      startTransition(async () => {
        const result = await settled(() => updatePlannerEvent(event.id, {
          title: event.title, calendarId: event.calendar_id, isAllDay: event.is_all_day,
          startDate: occurrence.dateKey, startTime: newStartTime, durationMinutes: occurrence.durationMinutes ?? event.duration_minutes ?? 60,
          allDayDurationDays: event.all_day_duration_days, location: event.location ?? '', notes: event.notes ?? '',
          recurrence: null, reminderOffsets: event.reminder_offsets,
        }, 'series', originalDate));
        if (result.error) { showError(`Couldn’t move ${occurrence.title}. ${result.error}`); return; }
        router.refresh();
        if (autoResolve) void runAutoResolve();
      });
    }
  };
  const selectedDate = initialData.selectedDateKey;
  // Week view spans the loaded Monday–Sunday; day view shows only the selected day (reusing the same week data).
  const dates = useMemo(
    () => view === 'day' ? [selectedDate] : Array.from({ length: 7 }, (_, index) => addCalendarDays(initialData.startDateKey, index)),
    [view, selectedDate, initialData.startDateKey]
  );
  // The mobile day strip always offers the whole loaded week for quick day switching, even in day view.
  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, index) => addCalendarDays(initialData.startDateKey, index)), [initialData.startDateKey]);
  // Done state for habit and task blocks, from the loaded state (the same rule auto-resolve uses). The grid shows it
  // as a muted block; the block editor offers the "Mark done" control seeded from the same data.
  const isBlockDone = useMemo(() => plannerBlockDoneCheck(initialData), [initialData]);
  const doneControlFor = useMemo(() => {
    const { blockHabits, blocks, habitCompletions, blockTaskStatus, timeZone } = initialData;
    const habitsById = new Map(blockHabits.map((habit) => [habit.id, habit]));
    const blockById = new Map(blocks.map((block) => [block.id, block]));
    return function blockControlFor(occurrence: PlannerOccurrence) {
      const block = blockById.get(occurrence.sourceId);
      if (occurrence.kind === 'task') {
        const status = block?.task_id ? blockTaskStatus?.[block.task_id] : undefined;
        return status ? <TaskBlockControl key={occurrence.occurrenceKey} task={status} timeZone={timeZone} /> : null;
      }
      const habit = block?.habit_id ? habitsById.get(block.habit_id) : undefined;
      // A failed completions read leaves the state unknown: no mark, so a log can't overwrite a real value.
      if (!habit || !habitCompletions) return null;
      const completion = habitCompletions[plannerHabitCompletionKey(habit.id, occurrence.dateKey)];
      return <HabitBlockControl key={occurrence.occurrenceKey} habit={habit} dateKey={occurrence.dateKey} todayKey={todayKey} completion={completion} onDone={() => router.refresh()} />;
    };
  }, [initialData, todayKey, router]);

  // Late badges come from loaded data only (never the block controls' local state). Task block: its one
  // occurrence, while the task is not complete as of today. Habit block: occurrences before today inside the
  // block's own undone run, showing the habit's push nudge day count.
  const lateDaysFor = useMemo(() => {
    const { habitBlockLateness, completedBlockTaskIds, blocks } = initialData;
    const completedTasks = new Set(completedBlockTaskIds ?? []);
    const breakDays = new Set(initialData.breakDays ?? []);
    const blockById = new Map(blocks.map((block) => [block.id, block]));
    return (occurrence: PlannerOccurrence) => {
      if (occurrence.dateKey >= todayKey) return 0;
      if (occurrence.kind === 'task') {
        const taskId = blockById.get(occurrence.sourceId)?.task_id;
        if (!completedBlockTaskIds || !taskId || completedTasks.has(taskId)) return 0;
        return breakAwareDaysLate(occurrence.dateKey, todayKey, breakDays);
      }
      if (occurrence.kind !== 'habit') return 0;
      const late = habitBlockLateness?.[occurrence.sourceId];
      return late && occurrence.dateKey >= late.runStart ? breakAwareDaysLate(late.lateSince, todayKey, breakDays) : 0;
    };
  }, [initialData, todayKey]);

  // Empty-day cue: a day with no timed (non all-day) occurrences gets a gentle prompt atop the timeline.
  const selectedDayHasTimed = useMemo(
    () => initialData.occurrences.some((item) => !item.isAllDay && item.dateKey <= selectedDate && item.endDateKey >= selectedDate),
    [initialData.occurrences, selectedDate]
  );

  // Close the ⋯ menu on Escape wherever focus sits (outside click is handled by FloatingLayer).
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMoreMenuOpen(false); moreMenuAnchor.current?.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [moreMenuOpen]);

  useEffect(() => {
    if (searchParams.get('orientation') && searchParams.get('view')) return;
    const rememberedOrientation = (window.localStorage.getItem('remy-planner-orientation') as Orientation | null) ?? orientation;
    const rememberedView = (window.localStorage.getItem('remy-planner-view') as PlannerView | null) ?? view;
    if (rememberedOrientation !== orientation || rememberedView !== view) {
      router.replace(dateUrl(pathname, selectedDate, rememberedOrientation, rememberedView), { scroll: false });
    }
  }, [orientation, pathname, router, searchParams, selectedDate, view]);

  const navigate = (dateKey: string, nextOrientation = orientation, nextView = view) => startTransition(() => {
    router.push(dateUrl(pathname, dateKey, nextOrientation, nextView), { scroll: false });
  });
  const changeOrientation = (value: Orientation) => {
    window.localStorage.setItem('remy-planner-orientation', value);
    startTransition(() => router.replace(dateUrl(pathname, selectedDate, value, view), { scroll: false }));
  };
  const changeView = (value: PlannerView) => {
    window.localStorage.setItem('remy-planner-view', value);
    startTransition(() => router.replace(dateUrl(pathname, selectedDate, orientation, value), { scroll: false }));
  };
  // Manual conflict resolution: one-day moves/skips of a block (exceptions), each with a toast offering Undo.
  const { start: workStart, end: workEnd } = workingHours;
  const slotSearch = useMemo<PlannerSlotSearch>(() => ({
    items: initialData.occurrences, workingHours: { start: workStart, end: workEnd }, timeZone: initialData.timeZone,
    todayKey, loadedThrough: initialData.endDateKey,
  }), [initialData.occurrences, initialData.timeZone, initialData.endDateKey, workStart, workEnd, todayKey]);
  const [toast, setToast] = useState<PlannerToastState | null>(null);
  const toastSeq = useRef(0);
  const nextToastId = () => { toastSeq.current += 1; return toastSeq.current; };
  // What the current toast's Undo or Retry would put back, so a later write to the same block day can withdraw it.
  const toastUndo = useRef<{ id: number; undo: PlannerUndo } | { id: number; moves: PlannerAutoMove[] } | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);
  const [moved, setMoved] = useState<{ keys: ReadonlySet<string>; seq: number } | null>(null);
  const movedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(movedTimer.current), []);
  const outlineMoved = (occurrenceKeys: string[]) => {
    window.clearTimeout(movedTimer.current);
    // A new seq replays the outline even when the same block was outlined a moment ago (e.g. move, then Undo).
    setMoved((current) => ({ keys: new Set(occurrenceKeys), seq: (current?.seq ?? 0) + 1 }));
    movedTimer.current = window.setTimeout(() => setMoved(null), 4000);
  };

  // Auto-resolve (opt-in): this session's automatic moves (MOVED tag, editor panel, Undo) and the banner about them.
  // Session state only: it lasts until the page is reloaded.
  const [autoMoves, setAutoMoves] = useState<ReadonlyMap<string, PlannerAutoMove>>(() => new Map());
  const autoMovedKeys = useMemo(() => new Set(autoMoves.keys()), [autoMoves]);
  const [notice, setNotice] = useState<PlannerAutoNotice>(EMPTY_AUTO_NOTICE);
  const [undoing, setUndoing] = useState<ReadonlySet<string>>(() => new Set());
  const [retrying, setRetrying] = useState(false);
  const markUndoing = (occurrenceKeys: string[], on: boolean) => setUndoing((current) => {
    const next = new Set(current);
    for (const key of occurrenceKeys) { if (on) next.add(key); else next.delete(key); }
    return next;
  });
  const forgetAutoMoves = (matches: (item: { blockId: string; originalDate: string }) => boolean, { stuck = false } = {}) => {
    setAutoMoves((current) => {
      const next = new Map([...current].filter(([, move]) => !matches(move)));
      return next.size === current.size ? current : next;
    });
    setNotice((current) => ({ ...current, moves: current.moves.filter((move) => !matches(move)), stuck: stuck ? current.stuck.filter((item) => !matches(item)) : current.stuck }));
  };
  /**
   * Withdraws the Undo (toast, banner line, editor panel) for a block day another write just changed, so an Undo can't
   * revert that later change. `keepAutoMoves`: only the toast (auto-resolve itself just moved the block again).
   */
  const invalidateUndo = (touched: TouchedBlock, { keepAutoMoves = false } = {}) => {
    const hits = (item: { blockId: string; originalDate: string }) => item.blockId === touched.blockId && (touched.originalDate === null || item.originalDate === touched.originalDate);
    const offered = toastUndo.current;
    const withdrawn = offered && ('undo' in offered ? hits(offered.undo) : offered.moves.some(hits));
    if (withdrawn) {
      const left = 'moves' in offered ? offered.moves.filter((move) => !hits(move)) : [];
      toastUndo.current = left.length ? { id: offered.id, moves: left } : null;
      setToast((current) => current?.id !== offered.id ? current : left.length ? undoAllFailedToast(left, offered.id) : null);
    }
    if (!keepAutoMoves) forgetAutoMoves(hits, { stuck: true });
  };

  const restore = (undo: PlannerUndo) => restorePlannerBlockException(undo.blockId, undo.originalDate, undo.previous, { ...(undo.pin ? { keepInPlace: true } : {}), expected: undo.expected })
    .catch(() => ({ error: 'failed' }));
  /** Shows how an Undo ended. `id`: the toast to update in place, or null for a new toast (`focus` moves focus to it). */
  const settleUndo = (undo: PlannerUndo, id: number | null, error: string | null, focus = false) => {
    const toastId = id ?? nextToastId();
    // Same toast id: the card (and a focused action button) stays in place while its text changes.
    const keepOther = (current: PlannerToastState | null) => id !== null && current !== null && current.id !== id;
    if (error === STALE_UNDO_ERROR) {
      // Changed elsewhere (another tab or device): a retry can't go through either, so show the current state instead.
      if (toastUndo.current?.id === toastId) toastUndo.current = null;
      setToast((current) => keepOther(current) ? current : { id: toastId, tone: 'error', message: error, focus });
      invalidateUndo(undo);
      router.refresh();
      return;
    }
    if (error) {
      toastUndo.current = { id: toastId, undo };
      setToast((current) => keepOther(current) ? current : { id: toastId, tone: 'error', message: undo.failed, action: { label: 'Retry', run: () => { void runUndo(toastId, undo); } } });
      return;
    }
    if (toastUndo.current?.id === toastId) toastUndo.current = null;
    setToast((current) => keepOther(current) ? current : { id: toastId, message: undo.done, focus });
    outlineMoved([undo.occurrenceKey]);
    undo.afterUndo?.();
  };
  const runUndo = async (id: number, undo: PlannerUndo) => {
    setToast((current) => current?.id === id ? { ...current, busy: true } : current);
    settleUndo(undo, id, (await restore(undo)).error);
  };
  const showToast = (message: string, undo?: PlannerUndo, focus = false) => {
    const id = nextToastId();
    toastUndo.current = undo ? { id, undo } : null;
    setToast({ id, message, focus, action: undo ? { label: 'Undo', run: () => { void runUndo(id, undo); } } : undefined });
  };

  const showError = (message: string, action?: PlannerToastState['action']) => {
    toastUndo.current = null;
    setToast({ id: nextToastId(), tone: 'error', message, action });
  };

  const autoUndo = (move: PlannerAutoMove): PlannerUndo => ({
    blockId: move.blockId, originalDate: move.originalDate, occurrenceKey: move.occurrenceKey, previous: move.previous, pin: true,
    // An automatic move only sets the start time of an occurrence that was not pinned.
    expected: { ...(move.previous ?? { isSkipped: false, movedDate: null, durationMinutes: null, keepInPlace: false }), startTime: move.to.startTime },
    done: `Move undone. ${move.title} is back at ${move.from.startTime}.`,
    failed: `Couldn’t undo. ${move.title} stays at ${move.to.startTime}.`,
    afterUndo: () => forgetAutoMoves((item) => item.blockId === move.blockId && item.originalDate === move.originalDate),
  });
  const undoAutoMove = async (move: PlannerAutoMove) => {
    const undo = autoUndo(move);
    markUndoing([move.occurrenceKey], true);
    const { error } = await restore(undo);
    markUndoing([move.occurrenceKey], false);
    // On success the banner line (with the focused Undo) goes away, so focus moves to the toast.
    settleUndo(undo, null, error, true);
  };
  const undoAllFailedToast = (failed: PlannerAutoMove[], id: number): PlannerToastState => ({
    id, tone: 'error',
    message: failed.length === 1
      ? `Couldn’t undo. ${failed[0].title} stays at ${failed[0].to.startTime}.`
      : `Couldn’t undo ${failed.length} moves. ${joinTitles(failed.map((move) => move.title))} stay where they were moved.`,
    action: { label: 'Retry', run: () => { void undoAllAutoMoves(failed, id); } },
  });
  const undoAllAutoMoves = async (moves: PlannerAutoMove[], toastId: number | null) => {
    const keys = moves.map((move) => move.occurrenceKey);
    if (toastId !== null) setToast((current) => current?.id === toastId ? { ...current, busy: true } : current);
    markUndoing(keys, true);
    const results = await Promise.all(moves.map(async (move) => ({ move, error: (await restore(autoUndo(move))).error })));
    markUndoing(keys, false);
    const undone = results.filter((item) => !item.error).map((item) => item.move);
    const stale = results.filter((item) => item.error === STALE_UNDO_ERROR).map((item) => item.move);
    const failed = results.filter((item) => item.error && item.error !== STALE_UNDO_ERROR).map((item) => item.move);
    for (const move of undone) autoUndo(move).afterUndo?.();
    if (undone.length) outlineMoved(undone.map((move) => move.occurrenceKey));
    if (stale.length) {
      for (const move of stale) invalidateUndo(move);
      router.refresh();
    }
    const id = toastId ?? nextToastId();
    toastUndo.current = failed.length ? { id, moves: failed } : null;
    if (failed.length) {
      setToast(undoAllFailedToast(failed, id));
    } else if (stale.length) {
      setToast({ id, tone: 'error', message: `${joinTitles(stale.map((move) => move.title))} ${stale.length === 1 ? 'was' : 'were'} changed since, so ${stale.length === 1 ? 'that move was' : 'those moves were'} not undone.`, focus: toastId === null });
    } else {
      setToast({ id, message: `Moves undone. ${joinTitles(undone.map((move) => move.title))} are back where they were.`, focus: toastId === null });
    }
  };
  /** "Move back" in an auto-moved block's editor: the same Undo; the editor closes once it went through, or when the block was changed elsewhere (the form is out of date). */
  const moveBack = async (move: PlannerAutoMove) => {
    const undo = autoUndo(move);
    const { error } = await restore(undo);
    if (error && error !== STALE_UNDO_ERROR) return undo.failed;
    setBlockOccurrence(null);
    settleUndo(undo, null, error, true);
    return null;
  };

  // The latest loaded week, for results that arrive after a refresh.
  const dataRef = useRef(initialData);
  useEffect(() => { dataRef.current = initialData; }, [initialData]);
  const applyAutoResult = ({ data, error }: { data: PlannerAutoResolveResult | null; error: string | null }) => {
    const week = dataRef.current;
    const loaded = new Map(week.occurrences.map((item) => [item.occurrenceKey, item]));
    const moves: PlannerAutoMove[] = (data?.moved ?? []).map((move) => ({ ...move, durationMinutes: loaded.get(move.occurrenceKey)?.durationMinutes ?? 0 }));
    const stuck: PlannerAutoStuck[] = (data?.couldNotMove ?? []).map((item) => ({ ...item, durationMinutes: loaded.get(item.occurrenceKey)?.durationMinutes ?? null }));
    const movedKeys = new Set(moves.map((move) => move.occurrenceKey));
    const failure = error ? { label: unmovedClashLabel(week.occurrences, week.blockExceptions, todayKey, movedKeys), partial: moves.length > 0 } : null;
    for (const move of moves) invalidateUndo(move, { keepAutoMoves: true });
    if (moves.length) {
      setAutoMoves((current) => new Map([...current, ...moves.map((move) => [move.occurrenceKey, move] as const)]));
      outlineMoved([...movedKeys]);
    }
    setNotice((current) => mergeAutoNotice(current, { moves, stuck, error: failure }));
    // Another tab or writer got there first: load its changes once. The pass is not run again.
    if (data?.stoppedEarly) router.refresh();
  };
  // One pass at a time; a trigger during a pass runs one more pass after it. Refreshes (its own included) never trigger one.
  const autoRun = useRef({ running: false, again: false });
  const runAutoResolve = async () => {
    const state = autoRun.current;
    if (state.running) { state.again = true; return; }
    state.running = true;
    try {
      do {
        state.again = false;
        const { startDateKey, selectedDateKey } = dataRef.current;
        applyAutoResult(await autoResolvePlannerConflicts(startDateKey, selectedDateKey).catch(() => ({ data: null, error: 'failed' })));
      } while (state.again);
    } finally {
      state.running = false;
    }
  };
  const retryAutoResolve = async () => {
    setRetrying(true);
    await runAutoResolve();
    setRetrying(false);
  };
  // Once per Planner load for each loaded week.
  const autoResolvedWeeks = useRef(new Set<string>());
  const loadedWeek = initialData.startDateKey;
  useEffect(() => {
    if (!autoResolve || autoResolvedWeeks.current.has(loadedWeek)) return;
    autoResolvedWeeks.current.add(loadedWeek);
    void runAutoResolve();
    // runAutoResolve reads the latest data through dataRef; re-running on its identity would loop on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResolve, loadedWeek]);
  const dismissNotice = (part: PlannerAutoNoticePart) => setNotice((current) => ({ ...current, [part]: part === 'error' ? null : [] }));
  const fixStuck = (item: PlannerAutoStuck) => {
    const occurrence = initialData.occurrences.find((candidate) => candidate.occurrenceKey === item.occurrenceKey);
    if (occurrence) setBlockOccurrence(occurrence);
    else setNotice((current) => ({ ...current, stuck: current.stuck.filter((entry) => entry.occurrenceKey !== item.occurrenceKey) }));
  };
  const movedOffEvent = (occurrence: PlannerOccurrence | undefined) => (occurrence && autoResolve
    ? [...autoMoves.values()].filter((move) => autoMoveClearedEvent(move, occurrence))
    : []);

  const resolveConflict: PlannerConflictHandler = async (request) => {
    const { occurrence } = request;
    const blockId = occurrence.sourceId;
    const originalDate = originalDateOf(occurrence);
    const stored = initialData.blockExceptions.find((item) => item.block_id === blockId && item.original_date === originalDate);
    const previous: PlannerBlockExceptionSnapshot | null = stored ? { isSkipped: stored.is_skipped, movedDate: stored.moved_date, startTime: stored.start_time, durationMinutes: stored.duration_minutes, keepInPlace: stored.keep_in_place } : null;
    const { title } = occurrence;
    const fromTime = (occurrence.startTime ?? '').slice(0, 5);
    // Only the moved block's own editor closes (focus then goes to the toast); an event editor with unsaved edits, or an
    // external event's sheet, stays open.
    const closing = blockOccurrence?.occurrenceKey === occurrence.occurrenceKey;
    if (request.type === 'tray') {
      const result = await deletePlannerBlock(blockId);
      if (result.error) return result.error;
      if (closing) setBlockOccurrence(null);
      invalidateUndo({ blockId, originalDate: null });
      showToast(`${title} is back in the tray.`, undefined, closing);
      return null;
    }
    const result = request.type === 'skip'
      ? await setPlannerBlockException(blockId, originalDate, { skipped: true })
      // Only this day moves; a duration the day already had is kept.
      : await setPlannerBlockException(blockId, originalDate, { movedDate: request.slot.dateKey === originalDate ? null : request.slot.dateKey, startTime: request.slot.startTime, durationMinutes: previous?.durationMinutes ?? null });
    if (result.error) return result.error;
    if (closing) setBlockOccurrence(null);
    invalidateUndo({ blockId, originalDate });
    const undo = { blockId, originalDate, occurrenceKey: occurrence.occurrenceKey, previous, expected: result.data && snapshotOf(result.data) };
    if (request.type === 'skip') {
      showToast(`Skipped ${title} ${plannerDayPhrase(occurrence.dateKey, todayKey)} on Planner`, { ...undo, done: `Skip undone. ${title} is back at ${fromTime}.`, failed: `Couldn’t undo. ${title} stays skipped.` }, closing);
      return null;
    }
    const sameDay = request.slot.dateKey === occurrence.dateKey;
    const to = sameDay ? request.slot.startTime : `${plannerDayWord(request.slot.dateKey, todayKey)} ${request.slot.startTime}`;
    const back = sameDay ? `at ${fromTime}` : `${plannerDayPhrase(occurrence.dateKey, todayKey)} at ${fromTime}`;
    outlineMoved([occurrence.occurrenceKey]);
    showToast(`Moved ${title} to ${to}`, { ...undo, done: `Move undone. ${title} is back ${back}.`, failed: `Couldn’t undo. ${title} stays at ${to}.` }, closing);
    return null;
  };

  // The daily log panel is gone (closed, or another day): save what is left. A failure is shown here; the draft stays.
  const saveClosedLog = async (logId: string) => {
    const error = await saveDayLogDraft(logId);
    if (error) showError(`Couldn’t save the daily log. ${error}`, { label: 'Retry', run: () => { dismissToast(); void saveClosedLog(logId); } });
  };

  const openOccurrence = (occurrence: PlannerOccurrence) => {
    // A read-only external event that clashes opens a sheet listing what's in its way; others open at the provider.
    if (occurrence.kind === 'external' && !occurrence.isAllDay && occurrence.conflictsWith?.length) {
      setExternalSheet(occurrence);
      return;
    }
    if (occurrence.kind === 'external') {
      if (occurrence.href) window.open(occurrence.href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (occurrence.isReadOnly && occurrence.href) { router.push(occurrence.href); return; }
    if (occurrence.kind === 'event') {
      setEventEditor({ occurrence, dateKey: occurrence.dateKey, startTime: occurrence.startTime ?? '09:00', duration: occurrence.durationMinutes ?? 60 });
    } else if (occurrence.kind === 'task' || occurrence.kind === 'habit') {
      setBlockOccurrence(occurrence);
    }
  };

  return <div className="mx-auto w-full max-w-[112rem] py-1 sm:py-3">
    <header className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:gap-x-1.5 sm:px-3 sm:py-4">
      <h1 className="mr-1 text-2xl font-semibold sm:text-3xl">Planner</h1>
      <div className="flex items-center gap-0.5">
        <Button variant="secondary" aria-label={view === 'day' ? 'Previous day' : 'Previous week'} onClick={() => navigate(view === 'day' ? addCalendarDays(selectedDate, -1) : addCalendarDays(initialData.startDateKey, -7))}><ChevronLeftIcon /></Button>
        <span className="px-1 text-sm font-semibold tabular-nums">{view === 'day' ? formatCalendarDateKey(selectedDate, { weekday: 'short', day: 'numeric', month: 'short' }) : <>{formatCalendarDateKey(initialData.startDateKey, { day: 'numeric', month: 'short' })} – {formatCalendarDateKey(initialData.endDateKey, { day: 'numeric', month: 'short' })}</>}</span>
        <Button variant="secondary" aria-label={view === 'day' ? 'Next day' : 'Next week'} onClick={() => navigate(view === 'day' ? addCalendarDays(selectedDate, 1) : addCalendarDays(initialData.startDateKey, 7))}><ChevronRightIcon /></Button>
      </div>
      <Button variant="secondary" onClick={() => navigate(todayKey)}>Today</Button>
      <div className="flex rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1" aria-label="Planner range">
        {(['day', 'week'] as const).map((value) => <button key={value} type="button" onClick={() => changeView(value)} aria-pressed={view === value} className={`min-h-11 rounded-lg px-3 text-sm font-semibold capitalize sm:px-2.5 ${view === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{value}</button>)}
      </div>
      <div className="ml-auto flex items-center gap-2 sm:order-2">
        <button ref={moreMenuAnchor} type="button" aria-label="More planner options" aria-expanded={moreMenuOpen} aria-haspopup="menu" onClick={() => setMoreMenuOpen((open) => !open)} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]"><MoreIcon className="h-5 w-5" /></button>
        <Button onClick={() => setEventEditor({ dateKey: selectedDate, startTime: '09:00', duration: 60 })}><PlusIcon /> <span className="hidden sm:inline">Add event</span><span className="sr-only sm:hidden">Add event</span></Button>
      </div>
      <div className="flex w-full items-center gap-2 sm:order-1 sm:w-auto">
        <span id="planner-zoom-label" className="text-xs font-semibold text-[var(--muted-foreground)] sm:sr-only">Time grid</span>
        <div role="group" aria-labelledby="planner-zoom-label" className="flex rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1">
          {PLANNER_ZOOM_LEVELS.map((value) => <button key={value} type="button" onClick={() => setZoom(value)} aria-pressed={zoom === value} className={`min-h-11 whitespace-nowrap rounded-lg px-2.5 text-sm sm:px-2 font-semibold ${zoom === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{PLANNER_ZOOM_LABELS[value]}</button>)}
        </div>
      </div>
      <FloatingLayer anchorRef={moreMenuAnchor} open={moreMenuOpen} onDismiss={() => setMoreMenuOpen(false)} align="end" className="z-50 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_12px_30px_rgb(48_61_52_/_0.18)]">
        <div role="menu" aria-label="More planner options" className="w-64 space-y-2">
          <div className="px-1">
            <p className="mb-1 text-xs font-semibold text-[var(--muted-foreground)]">Time axis</p>
            <div className="flex rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1" aria-label="Time axis orientation">
              {(['vertical', 'horizontal'] as const).map((value) => <button key={value} type="button" onClick={() => changeOrientation(value)} aria-pressed={orientation === value} className={`min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold capitalize ${orientation === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{value}</button>)}
            </div>
          </div>
          <button type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); setToolPanel('calendars'); }} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-medium hover:bg-[var(--secondary)]"><CalendarIcon /> Calendars</button>
          <button type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); setToolPanel('log'); }} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-medium hover:bg-[var(--secondary)]"><LogIcon /> Day log</button>
        </div>
      </FloatingLayer>
    </header>

    {autoResolve && <AutoResolveBanner notice={notice} todayKey={todayKey} undoing={undoing} retrying={retrying} onUndo={(move) => { void undoAutoMove(move); }} onUndoAll={() => { void undoAllAutoMoves(notice.moves, null); }} onFix={fixStuck} onRetry={() => { void retryAutoResolve(); }} onDismiss={dismissNotice} />}

    {reminderCues.length > 0 && <div className="mb-3"><ReminderCueStrip cues={reminderCues} headingId="planner-cues-heading" /></div>}

    <nav className="mb-3 grid grid-cols-7 gap-1 xl:hidden" aria-label="Select day">
      {weekDates.map((dateKey) => {
        const isSelected = dateKey === selectedDate;
        const isToday = dateKey === todayKey;
        return <button key={dateKey} type="button" onClick={() => navigate(dateKey)} aria-current={isSelected ? 'date' : undefined} className={`min-h-14 rounded-xl border px-1 py-2 text-center ${isSelected ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]' : isToday ? 'border-[var(--border)] bg-[var(--card)] text-[var(--primary)]' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]'}`}>
          <span className="block text-[10px] font-semibold uppercase">{formatCalendarDateKey(dateKey, { weekday: 'narrow' })}</span>
          <strong className="text-sm">{Number(dateKey.slice(-2))}</strong>
          {isToday && <span aria-hidden="true" className="mx-auto mt-0.5 block h-1 w-1 rounded-full bg-[var(--primary)]" />}
        </button>;
      })}
    </nav>

    <div className="mb-3 xl:hidden">
      <button type="button" onClick={() => setToolPanel('tray')} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm font-semibold text-[var(--foreground)]"><TaskIcon /> Tray</button>
    </div>

    <div className="grid min-w-0 gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="hidden space-y-3 xl:block xl:sticky xl:top-3 xl:max-h-[calc(100dvh-1.5rem)] xl:overflow-y-auto" aria-label="Planner tools">
        <UtilityRail data={initialData} selectedDate={selectedDate} onDateChange={navigate} onManageCalendars={() => setCalendarManager(true)} onSchedule={(sourceType, sourceId, title, weeklyQuota) => setBlockEditor({ sourceType, sourceId, title, weeklyQuota })} onDragItem={(item) => { draggedItem.current = item; }} onOpenLog={() => setToolPanel('log')} />
      </aside>
      <div className={`min-w-0 ${pending ? 'opacity-65' : ''}`} aria-busy={pending}>
        {!selectedDayHasTimed && <p className="mb-2 text-sm text-[var(--muted-foreground)]">Nothing planned — tap a time to add something</p>}
        <PlannerSchedule dates={dates} selectedDate={selectedDate} todayKey={todayKey} orientation={orientation} hourHeight={PLANNER_ZOOM_HOUR_HEIGHT[zoom]} occurrences={initialData.occurrences} onSelectDate={navigate} onCreate={(dateKey, startTime, duration) => setEventEditor({ dateKey, startTime, duration })} onOpen={openOccurrence} onDropItem={handleTimelineDrop} onReschedule={handleReschedule} lateDaysFor={lateDaysFor} isDone={isBlockDone} highlight={moved} autoMovedKeys={autoMovedKeys} timeZone={initialData.timeZone} />
        <p className="sr-only">Click or drag an empty time slot to create an event, or drag a task or habit from the tray onto the timeline to schedule it. All actions are also available through the keyboard-friendly event form.</p>
      </div>
    </div>

    {eventEditor && <EventEditor key={eventEditor.occurrence?.occurrenceKey ?? `${eventEditor.dateKey}:${eventEditor.startTime}`} openState={eventEditor} data={initialData} conflict={{ search: slotSearch, onResolve: resolveConflict }} movedOff={movedOffEvent(eventEditor.occurrence)} onClose={() => setEventEditor(null)} onSaved={(change) => {
      setEventEditor(null);
      router.refresh();
      if (autoResolve && change === 'saved') void runAutoResolve();
    }} />}
    {blockEditor && <BlockEditor key={`${blockEditor.sourceType}:${blockEditor.sourceId}:${blockEditor.initialDate ?? selectedDate}:${blockEditor.initialTime ?? ''}`} state={blockEditor} occurrences={initialData.occurrences} selectedDate={selectedDate} todayKey={todayKey} onClose={() => setBlockEditor(null)} onSaved={() => { setBlockEditor(null); router.refresh(); }} />}
    {blockOccurrence && <BlockOccurrenceEditor key={blockOccurrence.occurrenceKey} occurrence={blockOccurrence} data={initialData} doneControl={doneControlFor(blockOccurrence)} todayKey={todayKey} conflict={{ search: slotSearch, onResolve: resolveConflict }} autoMove={autoMoves.get(blockOccurrence.occurrenceKey)} onMoveBack={moveBack} onClose={() => setBlockOccurrence(null)} onSaved={(touched) => {
      setBlockOccurrence(null);
      if (touched) invalidateUndo(touched);
      router.refresh();
    }} />}
    {/* The sheet follows the loaded data, so a block moved out of the way drops off its list. */}
    {externalSheet && <ExternalEventSheet key={externalSheet.occurrenceKey} occurrence={initialData.occurrences.find((item) => item.occurrenceKey === externalSheet.occurrenceKey) ?? externalSheet} conflict={{ search: slotSearch, onResolve: resolveConflict }} onClose={() => setExternalSheet(null)} />}
    <PlannerUndoToast toast={toast} onDismiss={dismissToast} />
    <CalendarManager isOpen={calendarManager || toolPanel === 'calendars'} calendars={initialData.calendars} onClose={() => { setCalendarManager(false); setToolPanel(null); }} onChanged={() => router.refresh()} />
    <Modal isOpen={toolPanel === 'tray'} onClose={() => setToolPanel(null)} title="Tray" size="lg">
      <div className="space-y-5">
        <section aria-label="Tasks"><h3 className="text-sm font-semibold">Tasks</h3><TaskTray data={initialData} selectedDate={selectedDate} onSchedule={(id, title) => { setToolPanel(null); setBlockEditor({ sourceType: 'task', sourceId: id, title }); }} /></section>
        <section aria-label="Due habits"><h3 className="text-sm font-semibold">Due habits</h3><HabitTray data={initialData} onSchedule={(id, title, weeklyQuota) => { setToolPanel(null); setBlockEditor({ sourceType: 'habit', sourceId: id, title, weeklyQuota }); }} /></section>
      </div>
    </Modal>
    <Modal isOpen={toolPanel === 'log'} onClose={() => setToolPanel(null)} title="Daily log" size="lg"><DailyLogPanel key={selectedDate} data={initialData} onChanged={() => router.refresh()} onLeave={(logId) => { void saveClosedLog(logId); }} /></Modal>
  </div>;
}
type DragItem = { sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number };

function UtilityRail({ data, selectedDate, onDateChange, onManageCalendars, onSchedule, onDragItem, onOpenLog }: { data: PlannerWeekData; selectedDate: string; onDateChange: (date: string) => void; onManageCalendars: () => void; onSchedule: (type: 'task' | 'habit', id: string, title: string, weeklyQuota?: number) => void; onDragItem?: (item: DragItem) => void; onOpenLog: () => void }) {
  return <>
    <RailCard title="Jump to a day"><input type="date" value={selectedDate} onChange={(event) => onDateChange(event.target.value)} className="mt-3 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm" /></RailCard>
    <RailCard title="Calendars" action={<button type="button" onClick={onManageCalendars} className="min-h-11 text-sm font-semibold text-[var(--primary)]">Manage</button>}>
      <div className="mt-2 space-y-1">{data.calendars.map((calendar) => <CalendarVisibility key={calendar.id} calendar={calendar} />)}</div>
      {data.externalCalendars.length > 0 && <div className="mt-2 border-t border-[var(--border)] pt-2"><p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Read-only connections</p>{data.externalCalendars.map((calendar) => { const provider = data.externalConnections.find((item) => item.id === calendar.connection_id)?.provider; return <div key={calendar.id} className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm"><span aria-hidden="true" className="h-3 w-3 rounded-full" data-color={calendar.color_token} style={{ background: 'var(--planner-color)' }} /><span className="min-w-0 flex-1 truncate">{calendar.name}</span><span className="text-[10px] font-semibold text-[var(--muted-foreground)]">{provider === 'microsoft' ? 'Outlook' : 'Google'}</span>{calendar.is_private && <LockIcon />}</div>; })}<Link href="/settings/planner" className="mt-1 inline-flex min-h-11 items-center text-xs font-semibold text-[var(--primary)]">Connection settings <ChevronRightIcon /></Link></div>}
    </RailCard>
    <RailCard title="Task tray"><TaskTray data={data} selectedDate={selectedDate} onSchedule={(id, title) => onSchedule('task', id, title)} onDragItem={onDragItem} /></RailCard>
    <RailCard title="Due habits"><HabitTray data={data} onSchedule={(id, title, weeklyQuota) => onSchedule('habit', id, title, weeklyQuota)} onDragItem={onDragItem} /></RailCard>
    <RailCard title="Daily reflection"><p className="mt-2 text-xs text-[var(--muted-foreground)]">{data.dayLog ? `${data.dayLog.template_name} started` : `${data.dayLogTemplate?.name ?? 'Daily log'} is ready`}</p>{data.privateLogNotice && <p className="mt-2 flex gap-1 text-xs text-[var(--muted-foreground)]"><LockIcon /> Private log details stay hidden while Private is locked.</p>}<button type="button" onClick={onOpenLog} className="mt-2 min-h-11 text-sm font-semibold text-[var(--primary)]">{data.dayLog ? 'Open daily log' : 'Start daily log'}</button></RailCard>
    <RailCard title="Journal"><p className="mt-2 text-sm text-[var(--muted-foreground)]">{data.journalExists ? 'An entry exists for this day.' : 'No journal entry yet.'}</p><Link href={`/journal/${selectedDate}${data.journalExists ? '' : '/edit'}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--primary)]">{data.journalExists ? 'Open entry' : 'Write entry'} <ChevronRightIcon /></Link></RailCard>
  </>;
}

function RailCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_20px_rgb(48_61_52_/_0.05)]"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{title}</p>{action}</div>{children}</section>;
}

function CalendarVisibility({ calendar }: { calendar: PlannerCalendar }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toggle = (isVisible: boolean) => startTransition(async () => {
    setError(null);
    const result = await settled(() => setPlannerCalendarVisibility(calendar.id, isVisible));
    if (result.error) setError(`Couldn’t change ${calendar.name}. ${result.error}`); else router.refresh();
  });
  return <><label className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm"><input type="checkbox" checked={calendar.is_visible} disabled={pending} onChange={(event) => toggle(event.target.checked)} /><span className="h-3 w-3 rounded-full" data-color={calendar.color_token} style={{ background: 'var(--planner-color)' }} /><span className="min-w-0 flex-1 truncate">{calendar.name}</span>{calendar.is_private && <LockIcon />}</label>{error && <p role="alert" className="px-1 text-xs text-[var(--danger)]">{error}</p>}</>;
}

function TaskTray({ data, selectedDate, onSchedule, onDragItem }: { data: PlannerWeekData; selectedDate: string; onSchedule: (id: string, title: string) => void; onDragItem?: (item: DragItem) => void }) {
  const [tab, setTab] = useState<'due' | 'all'>('due');
  const tasks = tab === 'due' ? data.openTasks.filter((task) => task.task_date <= selectedDate) : data.openTasks;
  return <div className="mt-2"><div className="flex rounded-lg bg-[var(--secondary)] p-1">{([['due', 'Due & carryover'], ['all', 'All open']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setTab(value)} className={`min-h-11 flex-1 rounded-md px-1 text-[11px] font-semibold ${tab === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{label}</button>)}</div><div className="mt-2 max-h-72 space-y-2 overflow-y-auto">{tasks.length ? tasks.map((task) => <div key={task.id} draggable={Boolean(onDragItem)} onDragStart={onDragItem ? (event) => { onDragItem({ sourceType: 'task', sourceId: task.id, title: task.name }); if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', task.name); } } : undefined} className={`flex items-center gap-2 rounded-lg bg-[var(--secondary)] p-2 ${onDragItem ? 'cursor-grab active:cursor-grabbing' : ''}`}><span className="min-w-0 flex-1 truncate text-xs font-medium">{task.name}</span><button type="button" onClick={() => onSchedule(task.id, task.name)} className="planner-rail-action min-h-11 rounded-lg px-2 text-xs font-semibold text-[var(--primary)]">Schedule</button></div>) : <p className="py-2 text-xs text-[var(--muted-foreground)]">No open tasks here.</p>}</div></div>;
}

function HabitTray({ data, onSchedule, onDragItem }: { data: PlannerWeekData; onSchedule: (id: string, title: string, weeklyQuota?: number) => void; onDragItem?: (item: DragItem) => void }) {
  return <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">{data.dueHabits.length ? data.dueHabits.map((habit) => {
    const weeklyQuota = habit.schedule_type === 'times_per_week' ? weeklyQuotaOf(habit) : undefined;
    return <div key={habit.id} draggable={Boolean(onDragItem)} onDragStart={onDragItem ? (event) => { onDragItem({ sourceType: 'habit', sourceId: habit.id, title: habit.name, weeklyQuota }); if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', habit.name); } } : undefined} className={`flex items-center gap-2 rounded-lg bg-[var(--secondary)] p-2 ${onDragItem ? 'cursor-grab active:cursor-grabbing' : ''}`}><span className="min-w-0 flex-1 truncate text-xs font-medium">{habit.name}</span><button type="button" onClick={() => onSchedule(habit.id, habit.name, weeklyQuota)} className="planner-rail-action min-h-11 rounded-lg px-2 text-xs font-semibold text-[var(--primary)]">Plan</button></div>;
  }) : <p className="py-2 text-xs text-[var(--muted-foreground)]">No habits due.</p>}</div>;
}

type ConflictTools = { search: PlannerSlotSearch; onResolve: PlannerConflictHandler };

/** The saved occurrence when the editor's draft still matches its date, time and length (its conflicts are still current). */
function unchangedSaved(occurrence: PlannerOccurrence | undefined, items: PlannerOccurrence[], draft: { date: string; time: string; duration: number }) {
  const saved = occurrence && items.find((item) => item.occurrenceKey === occurrence.occurrenceKey);
  if (!saved || saved.isAllDay || !saved.conflictsWith?.length) return undefined;
  return saved.dateKey === draft.date && (saved.startTime ?? '').slice(0, 5) === draft.time && saved.durationMinutes === draft.duration ? saved : undefined;
}

function EventEditor({ openState, data, conflict, movedOff = [], onClose, onSaved }: { openState: { occurrence?: PlannerOccurrence; dateKey: string; startTime: string; duration: number }; data: PlannerWeekData; conflict?: ConflictTools; movedOff?: PlannerAutoMove[]; onClose: () => void; onSaved: (change: 'saved' | 'deleted') => void }) {
  const occurrence = openState.occurrence;
  const event = occurrence ? data.events.find((item) => item.id === occurrence.sourceId) : undefined;
  const originalDate = occurrence?.occurrenceKey.split(':').at(-1);
  const recurrenceValue = event?.recurrence;
  const [title, setTitle] = useState(occurrence?.title ?? event?.title ?? '');
  const [calendarId, setCalendarId] = useState(event?.calendar_id ?? data.calendars.find((item) => item.is_default)?.id ?? data.calendars[0]?.id ?? '');
  const [date, setDate] = useState(occurrence?.dateKey ?? openState.dateKey);
  const [time, setTime] = useState((occurrence?.startTime ?? event?.start_time ?? openState.startTime).slice(0, 5));
  const [duration, setDuration] = useState(occurrence?.durationMinutes ?? event?.duration_minutes ?? openState.duration);
  const [allDay, setAllDay] = useState(event?.is_all_day ?? false);
  const [allDayDays, setAllDayDays] = useState(occurrence?.isAllDay ? calendarDaysBetween(occurrence.dateKey, occurrence.endDateKey) + 1 : event?.all_day_duration_days ?? 1);
  // The opened occurrence's own text; null there means it was cleared for this day.
  const [location, setLocation] = useState((occurrence?.location === undefined ? event?.location : occurrence.location) ?? '');
  const [notes, setNotes] = useState((occurrence?.notes === undefined ? event?.notes : occurrence.notes) ?? '');
  const [repeat, setRepeat] = useState<'none' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'>(recurrenceValue?.frequency ?? 'none');
  const [interval, setInterval] = useState(recurrenceValue?.interval ?? 1);
  const [weekdays, setWeekdays] = useState<string[]>(recurrenceValue?.byWeekday ?? []);
  const [monthDay, setMonthDay] = useState<number | ''>(recurrenceValue?.byMonthDay?.[0] ?? '');
  const [ordinalWeekday, setOrdinalWeekday] = useState(recurrenceValue?.byOrdinalWeekday?.[0]?.weekday ?? '');
  const [ordinal, setOrdinal] = useState<number | ''>(recurrenceValue?.byOrdinalWeekday?.[0]?.ordinal ?? '');
  const [months, setMonths] = useState<number[]>(recurrenceValue?.byMonth ?? []);
  const [setPosition, setSetPosition] = useState<number | ''>(recurrenceValue?.bySetPosition?.[0] ?? '');
  const [endMode, setEndMode] = useState<'never' | 'until' | 'count'>(recurrenceValue?.until ? 'until' : recurrenceValue?.count ? 'count' : 'never');
  const [until, setUntil] = useState(recurrenceValue?.until ?? '');
  const [count, setCount] = useState(recurrenceValue?.count ?? 10);
  const [reminders, setReminders] = useState<number[]>(event?.reminder_offsets ?? []);
  const [scope, setScope] = useState<PlannerSeriesScope>(event?.recurrence ? 'occurrence' : 'series');
  const [error, setError] = useState<string | null>(null);
  // An exception can't hold these: they belong to the whole series, so a one-time change goes back to the saved ones.
  const seriesFieldsLocked = Boolean(event?.recurrence) && scope === 'occurrence';
  const changeScope = (next: PlannerSeriesScope) => {
    setScope(next);
    if (next !== 'occurrence' || !event) return;
    setAllDay(event.is_all_day);
    setCalendarId(event.calendar_id);
    setReminders(event.reminder_offsets);
  };
  const durationField = useDurationField(duration, setDuration, 2880);
  const [pending, startTransition] = useTransition();
  const draftConflicts = useMemo(
    () => findDraftConflicts({ kind: 'event', dateKey: date, startTime: time, durationMinutes: duration, isAllDay: allDay, excludeSourceId: event?.id }, data.occurrences),
    [allDay, data.occurrences, date, duration, event?.id, time],
  );
  // The saved event's clashes get the resolution panel while the draft keeps its time; an edited draft gets the live notice.
  const savedConflict = conflict && !allDay ? unchangedSaved(occurrence, data.occurrences, { date, time, duration }) : undefined;

  const recurrence = (): PlannerRecurrenceRule | null => repeat === 'none' ? null : {
    frequency: repeat, interval,
    ...(repeat === 'WEEKLY' && weekdays.length ? { byWeekday: weekdays as PlannerRecurrenceRule['byWeekday'] } : {}),
    ...((repeat === 'MONTHLY' || repeat === 'YEARLY') && monthDay !== '' ? { byMonthDay: [Number(monthDay)] } : {}),
    ...(repeat !== 'WEEKLY' && weekdays.length ? { byWeekday: weekdays as PlannerRecurrenceRule['byWeekday'] } : {}),
    ...(ordinalWeekday && ordinal !== '' ? { byOrdinalWeekday: [{ weekday: ordinalWeekday as NonNullable<PlannerRecurrenceRule['byOrdinalWeekday']>[number]['weekday'], ordinal: Number(ordinal) }] } : {}),
    ...(repeat === 'YEARLY' && months.length ? { byMonth: months } : {}),
    ...(setPosition !== '' ? { bySetPosition: [Number(setPosition)] } : {}),
    ...(endMode === 'until' ? { until } : endMode === 'count' ? { count } : {}),
  };
  const submit = () => { if (durationField.check(allDay)) send(); };
  const send = () => startTransition(async () => {
    setError(null);
    const input: PlannerEventInput = { title, calendarId, isAllDay: allDay, startDate: date, startTime: time, durationMinutes: duration, allDayDurationDays: allDayDays, location, notes, recurrence: recurrence(), reminderOffsets: reminders };
    const result = await settled(() => event ? updatePlannerEvent(event.id, input, scope, originalDate) : createPlannerEvent(input));
    if (result.error) setError(result.error); else onSaved('saved');
  });
  const remove = () => event && startTransition(async () => {
    const result = await settled(() => deletePlannerEvent(event.id, scope, originalDate));
    if (result.error) setError(result.error); else onSaved('deleted');
  });

  return <Modal isOpen onClose={onClose} title={event ? 'Edit event' : 'New event'} size="xl">
    <div className="space-y-4">
      <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus className="planner-input" /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Calendar"><Select value={calendarId} disabled={seriesFieldsLocked} onChange={(e) => setCalendarId(e.target.value)} className="planner-input disabled:opacity-60">{data.calendars.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}</Select></Field><label className={`flex min-h-11 items-center gap-2 pt-6 text-sm font-medium ${seriesFieldsLocked ? 'opacity-60' : ''}`}><input type="checkbox" checked={allDay} disabled={seriesFieldsLocked} onChange={(e) => setAllDay(e.target.checked)} /> All-day event</label></div>
      <div className="grid gap-4 sm:grid-cols-3"><Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="planner-input" /></Field>{allDay ? <Field label="Days"><input type="number" min={1} max={366} value={allDayDays} onChange={(e) => setAllDayDays(Number(e.target.value))} className="planner-input" /></Field> : <><Field label="Start time"><input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className="planner-input" /></Field>{durationField.render('Minutes')}</>}</div>
      {savedConflict && conflict && <EventConflictPanel occurrence={savedConflict} search={conflict.search} onAction={conflict.onResolve} />}
      {!savedConflict && !draftConflicts.length && movedOff.length > 0 && <p className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-3 text-sm text-[var(--foreground)]">No conflicts. {joinTitles(movedOff.map((move, index) => `${move.title}${index === 0 ? ' was moved' : ''} to ${move.to.startTime}`))}.</p>}
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Location"><input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={500} className="planner-input" /></Field><Field label="Repeat"><Select value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)} className="planner-input"><option value="none">Does not repeat</option><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></Select></Field></div>
      {repeat !== 'none' && <fieldset className="rounded-xl border border-[var(--border)] p-3"><legend className="px-1 text-sm font-semibold">Recurrence</legend><div className="grid gap-3 sm:grid-cols-2"><Field label="Every"><div className="flex items-center gap-2"><input type="number" min={1} max={999} value={interval} onChange={(e) => setInterval(Number(e.target.value))} className="planner-input" /><span className="text-sm lowercase">{repeat}</span></div></Field>{(repeat === 'MONTHLY' || repeat === 'YEARLY') && <Field label="Month day (negative counts from end)"><input type="number" min={-31} max={31} value={monthDay} onChange={(e) => setMonthDay(e.target.value ? Number(e.target.value) : '')} className="planner-input" /></Field>}</div>{repeat === 'WEEKLY' && <WeekdayChoices values={weekdays} onChange={setWeekdays} />}<details className="mt-3 rounded-xl bg-[var(--secondary)] p-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Advanced recurrence controls</summary>{repeat !== 'DAILY' && repeat !== 'WEEKLY' && <><p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">Weekdays</p><WeekdayChoices values={weekdays} onChange={setWeekdays} /></>}{repeat === 'YEARLY' && <fieldset className="mt-3"><legend className="text-xs font-semibold text-[var(--muted-foreground)]">Months</legend><div className="mt-2 grid grid-cols-6 gap-1">{Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <label key={month} className={`flex min-h-11 items-center justify-center rounded-lg border text-xs ${months.includes(month) ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}><input type="checkbox" className="sr-only" checked={months.includes(month)} onChange={() => setMonths((items) => items.includes(month) ? items.filter((item) => item !== month) : [...items, month])} />{month}</label>)}</div></fieldset>}<div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label="Ordinal weekday"><Select value={ordinalWeekday} onChange={(event) => setOrdinalWeekday(event.target.value as typeof ordinalWeekday)} className="planner-input"><option value="">None</option>{weekdayCodes.map((day) => <option key={day}>{day}</option>)}</Select></Field><Field label="Ordinal (-5 to 5)"><input type="number" min={-5} max={5} value={ordinal} onChange={(event) => setOrdinal(event.target.value ? Number(event.target.value) : '')} className="planner-input" /></Field><Field label="Set position"><input type="number" min={-366} max={366} value={setPosition} onChange={(event) => setSetPosition(event.target.value ? Number(event.target.value) : '')} className="planner-input" /></Field></div><p className="mt-2 text-xs text-[var(--muted-foreground)]">Negative values count from the end, such as −1 for the last matching weekday.</p></details><div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="Ends"><Select value={endMode} onChange={(e) => setEndMode(e.target.value as typeof endMode)} className="planner-input"><option value="never">Never</option><option value="until">On date</option><option value="count">After occurrences</option></Select></Field>{endMode === 'until' && <Field label="Until"><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="planner-input" /></Field>}{endMode === 'count' && <Field label="Count"><input type="number" min={1} max={10000} value={count} onChange={(e) => setCount(Number(e.target.value))} className="planner-input" /></Field>}</div></fieldset>}
      <fieldset disabled={seriesFieldsLocked} className="disabled:opacity-60"><legend className="text-sm font-semibold">Remind me</legend><ReminderChoiceGroups values={reminders} onChange={setReminders} /></fieldset>
      {seriesFieldsLocked && <p className="text-xs text-[var(--muted-foreground)]">Repeat, all-day, calendar and reminders apply to every time. Choose “Entire series” to change them.</p>}
      <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={10000} className="planner-input resize-y" /></Field>
      {event?.recurrence && <Field label="Apply changes to"><Select value={scope} onChange={(e) => changeScope(e.target.value as PlannerSeriesScope)} className="planner-input"><option value="occurrence">This occurrence</option><option value="following">This and following</option><option value="series">Entire series</option></Select><p className="mt-1 text-xs text-[var(--muted-foreground)]">Changing the recurrence pattern clears affected future exceptions.</p></Field>}
      {!savedConflict && <ConflictNotice clashes={draftConflicts} />}
      {error && <p role="alert" className="rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    </div>
    <ModalFooter danger={event ? <Button type="button" variant="danger" disabled={pending} onClick={remove}>Delete</Button> : undefined}><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="button" isLoading={pending} onClick={submit}>{event ? 'Save changes' : 'Create event'}</Button></ModalFooter>
  </Modal>;
}

type BlockEditorState = { sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number; initialDate?: string; initialTime?: string };

const MAX_REMINDERS = 8;
function reminderLabel(offset: number) {
  const n = Math.abs(offset);
  return `${n % 1440 === 0 ? `${n / 1440} d` : n % 60 === 0 ? `${n / 60} h` : `${n} min`}${offset < 0 ? ' after' : ''}`;
}

/** Before/after-start reminder chips from the shared choice list; offsets without a chip are shown as extra checked chips so they can be removed. */
function ReminderChoiceGroups({ values, onChange }: { values: number[]; onChange: (values: number[]) => void }) {
  const id = useId();
  const full = values.length >= MAX_REMINDERS;
  return <>{([['before', 'Before'], ['after', 'After start']] as const).map(([group, heading]) => {
    const choices = REMINDER_CHOICES.filter((choice) => choice.group === group);
    const extras = values.filter((value) => (value < 0) === (group === 'after') && !REMINDER_CHOICES.some((choice) => choice.value === value)).map((value) => ({ value, label: reminderLabel(value) }));
    return <div key={group} role="group" aria-labelledby={`${id}-${group}`} className="mt-2"><p id={`${id}-${group}`} className="text-xs font-semibold text-[var(--muted-foreground)]">{heading}</p><div className="mt-1 flex flex-wrap gap-2">{[...choices, ...extras].map(({ value, label }) => <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-xs transition-colors has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:checked]:border-[color:color-mix(in_srgb,var(--primary)_45%,transparent)] has-[:checked]:bg-[var(--primary-soft)] has-[:checked]:text-[var(--primary-text)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)]"><input type="checkbox" className="sr-only" checked={values.includes(value)} disabled={full && !values.includes(value)} onChange={() => onChange(values.includes(value) ? values.filter((item) => item !== value) : [...values, value])} />{label}</label>)}</div></div>;
  })}{full && <p className="mt-2 text-xs text-[var(--muted-foreground)]">Up to {MAX_REMINDERS} reminders.</p>}</>;
}

/** Opens an already-planned habit/task block in the full scheduling form (same fields as scheduling a new one). */
function BlockOccurrenceEditor({ occurrence, data, doneControl, todayKey, conflict, autoMove, onMoveBack, onClose, onSaved }: { occurrence: PlannerOccurrence; data: PlannerWeekData; doneControl: ReactNode; todayKey: string; conflict?: ConflictTools; autoMove?: PlannerAutoMove; onMoveBack?: (move: PlannerAutoMove) => Promise<string | null>; onClose: () => void; onSaved: (touched?: TouchedBlock) => void }) {
  const block = data.blocks.find((item) => item.id === occurrence.sourceId);
  const habit = block?.habit_id ? data.blockHabits.find((item) => item.id === block.habit_id) : undefined;
  const weeklyQuota = habit?.schedule_type === 'times_per_week' ? weeklyQuotaOf(habit) : undefined;
  const state: BlockEditorState = { sourceType: occurrence.kind === 'task' ? 'task' : 'habit', sourceId: block?.task_id ?? block?.habit_id ?? '', title: occurrence.title, weeklyQuota, initialDate: occurrence.dateKey, initialTime: (occurrence.startTime ?? '09:00').slice(0, 5) };
  return <BlockEditor state={state} occurrences={data.occurrences} selectedDate={occurrence.dateKey} todayKey={todayKey} occurrence={occurrence} block={block} doneControl={doneControl} conflict={conflict} autoMove={autoMove} onMoveBack={onMoveBack} onClose={onClose} onSaved={onSaved} />;
}

function BlockEditor({ state, occurrences, selectedDate, todayKey, occurrence, block, doneControl, conflict, autoMove, onMoveBack, onClose, onSaved }: { state: BlockEditorState; occurrences: PlannerOccurrence[]; selectedDate: string; todayKey: string; occurrence?: PlannerOccurrence; block?: PlannerBlock; doneControl?: ReactNode; conflict?: ConflictTools; autoMove?: PlannerAutoMove; onMoveBack?: (move: PlannerAutoMove) => Promise<string | null>; onClose: () => void; onSaved: (touched?: TouchedBlock) => void }) {
  const editing = Boolean(occurrence && block);
  const originalDate = occurrence ? originalDateOf(occurrence) : '';
  const [date, setDate] = useState(state.initialDate ?? selectedDate);
  const [time, setTime] = useState(state.initialTime ?? '09:00');
  const [duration, setDuration] = useState(occurrence?.durationMinutes ?? block?.duration_minutes ?? 30);
  const [reminders, setReminders] = useState<number[]>(block?.reminder_offsets ?? []);
  const [weekdays, setWeekdays] = useState<number[]>(block?.quota_weekdays ?? []);
  const [scope, setScope] = useState<BlockEditScope>('occurrence');
  const [error, setError] = useState<string | null>(null);
  const durationField = useDurationField(duration, setDuration, 1440);
  const [pending, startTransition] = useTransition();
  const isHabit = state.sourceType === 'habit';
  // The done control is the first button in the body; open on the item name instead so a key-up from the opening keypress cannot toggle it.
  const nameRef = useRef<HTMLParagraphElement>(null);
  const draftConflicts = useMemo(
    () => findDraftConflicts({ kind: state.sourceType, dateKey: date, startTime: time, durationMinutes: duration, excludeKey: occurrence?.occurrenceKey }, occurrences),
    [date, duration, occurrence?.occurrenceKey, occurrences, state.sourceType, time],
  );
  const savedConflict = conflict && editing ? unchangedSaved(occurrence, occurrences, { date, time, duration }) : undefined;
  // A one-time change only moves/resizes this occurrence; reminders and preferred days belong to the whole schedule.
  const seriesFieldsLocked = editing && isHabit && scope === 'occurrence';
  const dateLocked = editing && isHabit && scope === 'series';
  // `touched`: the block day(s) the write changes, so an Undo offered for them is withdrawn.
  const run = (action: () => Promise<{ error: string | null }>, touched?: TouchedBlock) => startTransition(async () => { setError(null); const result = await settled(action); if (result.error) setError(result.error); else onSaved(touched); });
  const save = () => { if (durationField.check()) send(); };
  const send = () => {
    const plan = planBlockSave({ type: state.sourceType, id: state.sourceId }, { date, time, duration, reminders, weekdays }, editing ? { block: block!, originalDate, scope } : undefined);
    if (plan.action === 'create') return run(() => createPlannerBlock(plan.input));
    if (plan.action === 'update') return run(() => updatePlannerBlock(plan.id, plan.input), { blockId: plan.id, originalDate: null });
    return run(() => setPlannerBlockException(plan.id, plan.originalDate, plan.input), { blockId: plan.id, originalDate: plan.originalDate });
  };
  const skipOrRemove = () => run(() => isHabit ? setPlannerBlockException(block!.id, originalDate, { skipped: true }) : deletePlannerBlock(block!.id), { blockId: block!.id, originalDate: isHabit ? originalDate : null });
  const removeSchedule = () => run(() => deletePlannerBlock(block!.id), { blockId: block!.id, originalDate: null });
  const title = editing ? (isHabit ? 'Edit habit block' : 'Edit work session') : (isHabit ? 'Plan habit time' : 'Schedule work session');
  return <Modal isOpen onClose={onClose} title={title} initialFocusRef={doneControl ? nameRef : undefined}><div className="space-y-4">
    <p ref={nameRef} tabIndex={-1} className="font-semibold outline-none">{state.title}</p>
    {doneControl && <div className="border-b border-[var(--border)] pb-4">{doneControl}</div>}
    {editing && isHabit && <fieldset><legend className="text-sm font-semibold">Apply changes to</legend><div className="mt-2 grid grid-cols-2 gap-2">{([['occurrence', 'This time only'], ['series', 'All future times']] as const).map(([value, label]) => <label key={value} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-medium ${scope === value ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}><input type="radio" name="block-scope" className="sr-only" checked={scope === value} onChange={() => setScope(value)} />{label}</label>)}</div></fieldset>}
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Date"><input type="date" value={date} disabled={dateLocked} onChange={(e) => setDate(e.target.value)} className="planner-input disabled:opacity-60" />{!dateLocked && <div className="mt-2"><DateChips todayKey={todayKey} value={date} onSelect={setDate} /></div>}{dateLocked && <p className="mt-1 text-xs text-[var(--muted-foreground)]">Every time follows the habit’s schedule.</p>}</Field><Field label="Start time"><input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className="planner-input" /></Field></div>
    {durationField.render('Duration (minutes)')}
    {autoMove && onMoveBack && <AutoMovedPanel move={autoMove} todayKey={todayKey} onMoveBack={onMoveBack} />}
    {savedConflict && conflict && <BlockConflictPanel occurrence={savedConflict} search={conflict.search} onAction={conflict.onResolve} />}
    {state.weeklyQuota && <fieldset disabled={seriesFieldsLocked} className="disabled:opacity-60"><legend className="text-sm font-semibold">Choose {state.weeklyQuota} preferred weekday{state.weeklyQuota === 1 ? '' : 's'}</legend><div className="mt-2 grid grid-cols-7 gap-1">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((label, index) => <label key={index} className={`flex min-h-11 items-center justify-center rounded-lg border text-xs font-semibold ${weekdays.includes(index) ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}><input type="checkbox" className="sr-only" checked={weekdays.includes(index)} onChange={() => setWeekdays((items) => items.includes(index) ? items.filter((item) => item !== index) : [...items, index])} />{label}</label>)}</div><p className="mt-2 text-xs text-[var(--muted-foreground)]">The number of selected days must match this habit’s weekly quota.</p></fieldset>}
    <fieldset disabled={seriesFieldsLocked} className="disabled:opacity-60"><legend className="text-sm font-semibold">Reminders</legend><ReminderChoiceGroups values={reminders} onChange={setReminders} /></fieldset>
    {seriesFieldsLocked && <p className="text-xs text-[var(--muted-foreground)]">Reminders{state.weeklyQuota ? ' and preferred days' : ''} apply to every time. Choose “All future times” to change them.</p>}
    {!savedConflict && <ConflictNotice clashes={draftConflicts} />}
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {editing && !isHabit && <p className="text-xs text-[var(--muted-foreground)]">Moving or removing this session never changes the task’s due date or completion.</p>}
  </div><ModalFooter danger={editing ? <>
    <Button variant="danger" disabled={pending} onClick={skipOrRemove}>{isHabit ? 'Skip this time' : 'Remove session'}</Button>
    {isHabit && <Button variant="ghost" disabled={pending} onClick={removeSchedule}>Remove schedule</Button>}
  </> : undefined}>
    <Button variant="secondary" onClick={onClose}>Cancel</Button>
    <Button isLoading={pending} onClick={save}>{editing ? 'Save changes' : 'Add to planner'}</Button>
  </ModalFooter></Modal>;
}

/** The editor panel of a block auto-resolve moved this session: what happened, and the Undo (which pins the block). */
function AutoMovedPanel({ move, todayKey, onMoveBack }: { move: PlannerAutoMove; todayKey: string; onMoveBack: (move: PlannerAutoMove) => Promise<string | null> }) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const because = joinTitles(move.because);
  const back = async () => {
    setBusy(true);
    const failure = await onMoveBack(move).catch(() => `Couldn’t undo. ${move.title} stays at ${move.to.startTime}.`);
    setBusy(false);
    setError(failure);
  };
  return <section aria-labelledby={headingId} className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-3">
    <h3 id={headingId} className="flex items-center gap-1.5 text-sm font-bold text-[var(--primary-text)]"><CheckIcon /> Moved automatically</h3>
    <p className="mt-1 text-sm text-[var(--foreground)]">From {move.from.startTime} to {move.to.startTime}{because ? ` because of ${because}` : ''}. Only {move.from.dateKey === todayKey ? 'today’s' : 'this day’s'} occurrence.</p>
    <button type="button" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={busy ? undefined : () => { void back(); }} className="mt-2 flex min-h-11 w-full items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-disabled:cursor-wait">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Move back to {move.from.startTime}</span>
        <span className="block text-xs text-[var(--muted-foreground)]">{busy ? 'Moving back…' : because ? `Will clash with ${because} again` : 'Puts it back where it was'}</span>
      </span>
    </button>
    {error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--danger)]">{error}</p>}
  </section>;
}

/** A read-only Google/Outlook event that clashes: nothing to edit, but the blocks in its way can be moved. */
function ExternalEventSheet({ occurrence, conflict, onClose }: { occurrence: PlannerOccurrence; conflict: ConflictTools; onClose: () => void }) {
  const provider = occurrence.provider === 'microsoft' ? 'Outlook' : 'Google';
  // Open on the name, not the first move button: a Space key-up from the opening keypress must not trigger a move.
  const nameRef = useRef<HTMLParagraphElement>(null);
  return <Modal isOpen onClose={onClose} title={`${provider} event`} initialFocusRef={nameRef}>
    <div className="space-y-4">
      <div>
        <p ref={nameRef} tabIndex={-1} className="font-semibold outline-none">{occurrence.title}</p>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">Read-only · {occurrence.providerLabel ?? provider} · {formatCalendarDateKey(occurrence.dateKey, { weekday: 'short', day: 'numeric', month: 'short' })}, {plannerTimeRange(occurrence)}</p>
      </div>
      <EventConflictPanel occurrence={occurrence} search={conflict.search} onAction={conflict.onResolve} />
    </div>
    <ModalFooter>
      {occurrence.href && <a href={occurrence.href} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary')}>Open in {provider}</a>}
      <Button type="button" onClick={onClose}>Close</Button>
    </ModalFooter>
  </Modal>;
}

function CalendarManager({ isOpen, calendars, onClose, onChanged }: { isOpen: boolean; calendars: PlannerCalendar[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<PlannerCalendar['color_token']>('sage');
  const [isPrivate, setPrivate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<PlannerCalendar['color_token']>('sage');
  const [editPrivate, setEditPrivate] = useState(false);
  const [deletingCalendar, setDeletingCalendar] = useState<PlannerCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputFor = (calendar: PlannerCalendar, overrides: Partial<PlannerCalendarInput> = {}): PlannerCalendarInput => ({
    name: calendar.name,
    colorToken: calendar.color_token,
    isDefault: calendar.is_default,
    isVisible: calendar.is_visible,
    isPrivate: calendar.is_private,
    position: calendar.position,
    ...overrides,
  });
  const run = (operation: () => Promise<{ error: string | null }>, after?: () => void) => startTransition(async () => {
    setError(null);
    const result = await settled(operation);
    if (result.error) setError(result.error);
    else { after?.(); onChanged(); }
  });
  const move = (index: number, delta: -1 | 1) => {
    const otherIndex = index + delta;
    if (!calendars[otherIndex]) return;
    const calendar = calendars[index];
    const other = calendars[otherIndex];
    run(async () => {
      const first = await updatePlannerCalendar(calendar.id, inputFor(calendar, { position: otherIndex }));
      if (first.error) return first;
      return updatePlannerCalendar(other.id, inputFor(other, { position: index }));
    });
  };
  const beginEdit = (calendar: PlannerCalendar) => {
    setEditingId(calendar.id); setEditName(calendar.name); setEditColor(calendar.color_token); setEditPrivate(calendar.is_private); setError(null);
  };

  return <><Modal isOpen={isOpen} onClose={onClose} title="Calendars" size="lg"><div className="space-y-4">
    <div className="space-y-2">{calendars.map((calendar, index) => <section key={calendar.id} className="rounded-xl border border-[var(--border)] p-3" aria-label={`${calendar.name} calendar`}>
      {editingId === calendar.id ? <div className="space-y-3">
        <Field label="Calendar name"><input value={editName} onChange={(event) => setEditName(event.target.value)} maxLength={80} className="planner-input" /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Calendar color"><Select value={editColor} onChange={(event) => setEditColor(event.target.value as PlannerCalendar['color_token'])} className="planner-input">{colorOptions.map((item) => <option key={item.token} value={item.token}>{item.label}</option>)}</Select></Field><label className="flex min-h-11 items-center gap-2 pt-5 text-sm"><input type="checkbox" checked={editPrivate} onChange={(event) => setEditPrivate(event.target.checked)} /> Private calendar</label></div>
        <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" disabled={pending} onClick={() => setEditingId(null)}>Cancel edit</Button><Button isLoading={pending} onClick={() => run(() => updatePlannerCalendar(calendar.id, inputFor(calendar, { name: editName, colorToken: editColor, isPrivate: editPrivate })), () => setEditingId(null))}>Save calendar</Button></div>
      </div> : <>
        <div className="flex min-h-11 items-center gap-3"><span className="h-4 w-4 rounded-full" data-color={calendar.color_token} style={{ background: 'var(--planner-color)' }} /><span className="min-w-0 flex-1 font-medium">{calendar.name}</span>{calendar.is_default && <span className="rounded-full bg-[var(--primary-soft)] px-2 py-1 text-xs font-semibold text-[var(--primary)]">Default</span>}{calendar.is_private && <LockIcon />}</div>
        <div className="mt-2 flex flex-wrap gap-1 border-t border-[var(--border)] pt-2">
          {!calendar.is_default && <Button variant="ghost" disabled={pending} onClick={() => run(() => updatePlannerCalendar(calendar.id, inputFor(calendar, { isDefault: true })))}>Set default</Button>}
          <Button variant="ghost" aria-label={`Move ${calendar.name} up`} disabled={pending || index === 0} onClick={() => move(index, -1)}>Move up</Button>
          <Button variant="ghost" aria-label={`Move ${calendar.name} down`} disabled={pending || index === calendars.length - 1} onClick={() => move(index, 1)}>Move down</Button>
          <Button variant="ghost" disabled={pending} onClick={() => beginEdit(calendar)}>Edit</Button>
          <Button variant="danger" disabled={pending || calendars.length <= 1} onClick={() => setDeletingCalendar(calendar)}>Delete</Button>
        </div>
      </>}
    </section>)}</div>
    <fieldset className="rounded-xl bg-[var(--secondary)] p-4"><legend className="px-1 text-sm font-semibold">New calendar</legend><div className="mt-2 space-y-3"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="planner-input" /></Field><Field label="Color"><Select value={color} onChange={(e) => setColor(e.target.value as PlannerCalendar['color_token'])} className="planner-input">{colorOptions.map((item) => <option key={item.token} value={item.token}>{item.label}</option>)}</Select></Field><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} /> Private calendar</label><Button isLoading={pending} onClick={() => run(() => createPlannerCalendar({ name, colorToken: color, isPrivate, position: calendars.length }), () => setName(''))}>Create calendar</Button></div></fieldset>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">{error}</p>}
  </div><ModalFooter><Button variant="secondary" onClick={onClose}>Done</Button></ModalFooter></Modal>
  <ConfirmModal open={Boolean(deletingCalendar)} title="Delete calendar?" pending={pending} onClose={() => setDeletingCalendar(null)} onConfirm={() => { const target = deletingCalendar; if (!target) return; run(() => deletePlannerCalendar(target.id), () => setDeletingCalendar(null)); }}>
    Delete <span className="font-semibold text-[var(--foreground)]">{deletingCalendar?.name}</span>? Its planner events will also be deleted.
  </ConfirmModal></>;
}

function DailyLogPanel({ data, onChanged, onLeave }: { data: PlannerWeekData; onChanged: () => void; onLeave: (logId: string) => void }) {
  const [log, setLog] = useState<PlannerDayLog | null>(data.dayLog);
  // Follow newer server copies; an older one arriving late is ignored.
  if (data.dayLog && data.dayLog !== log && (!log || data.dayLog.updated_at > log.updated_at)) setLog(data.dayLog);
  const logId = log?.id;
  const stored = useSyncExternalStore(subscribeDayLogDrafts, () => getDayLogDraft(logId), () => undefined);
  // Unsaved edits win over any refresh; once saved, the draft gives way to a newer server copy.
  const draft = stored && log && (stored.dirty || stored.savedAt >= log.updated_at) ? stored : undefined;
  const values = draft?.values ?? log?.values ?? {};
  const isPrivate = draft?.isPrivate ?? log?.is_private ?? false;
  const locked = !data.dayLog && data.privateLogNotice && isPrivate && !draft?.dirty;
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const status = actionError ? 'error' : draft?.status ?? 'idle';
  const message = actionError ?? draft?.message;
  const adopt = (result: { data: PlannerDayLog | null; error: string | null }) => { if (result.error) { setActionError(result.error); } else { setActionError(null); setLog(result.data); onChanged(); } };
  const edit = (change: Partial<Pick<DayLogDraft, 'values' | 'isPrivate'>>) => {
    if (!log) return;
    setActionError(null);
    editDayLogDraft(log.id, { dateKey: data.selectedDateKey, values, isPrivate, savedAt: draft?.savedAt ?? log.updated_at, ...change });
  };
  const switchTemplate = async (id: string, templateId: string) => {
    if (!window.confirm('Switching templates resets this day’s values. Continue?')) return;
    // Saves first, so a late save of the old values can't land on the new template.
    await saveDayLogDraft(id);
    const result = await settled(() => switchPlannerDayLogTemplate(data.selectedDateKey, templateId));
    if (!result.error) dropDayLogDraft(id);
    adopt(result);
  };
  const leaveRef = useRef(onLeave);
  useEffect(() => { leaveRef.current = onLeave; });
  useEffect(() => {
    if (!logId) return;
    const saveWhenHidden = () => { if (document.visibilityState === 'hidden') void saveDayLogDraft(logId); };
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden);
      leaveRef.current(logId);
    };
  }, [logId]);
  if (!log || locked) return <div><p className="text-sm text-[var(--muted-foreground)]">Start with <strong>{data.dayLogTemplate?.name ?? 'Daily log'}</strong>. The fields are snapshotted so later template edits do not change this day.</p>{data.privateLogNotice && <p className="mt-3 rounded-xl bg-[var(--secondary)] p-3 text-sm"><LockIcon /> Private log details remain hidden while Private is locked.</p>}<Button className="mt-4" disabled={!data.dayLogTemplate} isLoading={pending} onClick={() => data.dayLogTemplate && startTransition(async () => adopt(await settled(() => startPlannerDayLog(data.selectedDateKey, data.dayLogTemplate!.id))))}>Start {data.dayLogTemplate?.name ?? 'daily log'}</Button>{actionError && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{actionError}</p>}</div>;
  const fields = log.template_snapshot;
  return <div id="daily-log"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{log.template_name}</p><p aria-live="polite" className={`text-xs ${status === 'error' ? 'text-[var(--danger)]' : 'text-[var(--muted-foreground)]'}`}>{status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? `Save error: ${message}` : 'Changes save automatically'}</p></div><label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-sm"><input type="checkbox" checked={isPrivate} onChange={(e) => edit({ isPrivate: e.target.checked })} /><LockIcon /> Private</label></div><div className="space-y-4">{fields.map((field) => <LogField key={field.id} field={field} value={values[field.id] ?? (field.type === 'checkbox' ? false : '')} onChange={(value) => edit({ values: { ...values, [field.id]: value } })} />)}</div>{data.logTemplates.length > 1 && <Field label="Switch template"><Select value={log.template_id ?? ''} onChange={(e) => { void switchTemplate(log.id, e.target.value); }} className="planner-input"><option value={log.template_id ?? ''}>{log.template_name}</option>{data.logTemplates.filter((item) => item.id !== log.template_id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>}{draft?.status === 'error' && <Button variant="secondary" className="mt-3" onClick={() => { void saveDayLogDraft(log.id); }}>Retry save</Button>}</div>;
}

function LogField({ field, value, onChange }: { field: PlannerLogField; value: PlannerLogValue; onChange: (value: PlannerLogValue) => void }) {
  if (field.type === 'checkbox') return <label className="flex min-h-11 items-center gap-3 rounded-xl border border-[var(--border)] px-3 text-sm font-medium"><input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />{field.label}</label>;
  if (field.type === 'long_text') return <Field label={field.label}><textarea value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} rows={4} className="planner-input resize-y" /></Field>;
  if (field.type === 'single_choice') return <Field label={field.label}><Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className="planner-input"><option value="">Choose…</option>{field.options?.map((option) => <option key={option}>{option}</option>)}</Select></Field>;
  if (field.type === 'rating') return <fieldset><legend className="text-sm font-semibold">{field.label}</legend><div className="mt-2 flex gap-2">{[1, 2, 3, 4, 5].map((rating) => <button key={rating} type="button" aria-pressed={Number(value) === rating} onClick={() => onChange(rating)} className={`h-11 w-11 rounded-xl border text-sm font-semibold ${Number(value) === rating ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]' : 'border-[var(--border)]'}`}>{rating}</button>)}</div></fieldset>;
  return <Field label={field.label}><input type={field.type === 'number' ? 'number' : field.type === 'time' ? 'time' : 'text'} value={String(value ?? '')} onChange={(e) => onChange(field.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)} className="planner-input" /></Field>;
}

function WeekdayChoices({ values, onChange }: { values: string[]; onChange: React.Dispatch<React.SetStateAction<string[]>> }) {
  return <div className="mt-2 flex flex-wrap gap-2">{weekdayCodes.map((day) => <label key={day} className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-2 text-xs font-semibold ${values.includes(day) ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]' : 'border-[var(--border)]'}`}><input type="checkbox" className="sr-only" checked={values.includes(day)} onChange={() => onChange((items) => items.includes(day) ? items.filter((item) => item !== day) : [...items, day])} />{day}</label>)}</div>;
}

/** Client-side mirror of the server rule; returns the message to show, or null when valid. */
function durationProblem(value: number, maxMinutes: number) {
  try { validateDurationMinutes(value, maxMinutes); return null; } catch (e) { return e instanceof Error ? e.message : 'Enter a valid duration.'; }
}

/** An editor's minutes field; `check` shows the server rule's message (none when `skip`) and focuses the field, true when valid. */
function useDurationField(duration: number, setDuration: (value: number) => void, maxMinutes: number) {
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const errorId = useId() + 'duration-error';
  const check = (skip = false) => { const problem = skip ? null : durationProblem(duration, maxMinutes); setError(problem); if (problem) ref.current?.focus(); return !problem; };
  const render = (label: string) => <Field label={label}><input ref={ref} type="number" min={5} max={maxMinutes} step={5} value={duration} onChange={(e) => { setDuration(Number(e.target.value)); if (error) setError(durationProblem(Number(e.target.value), maxMinutes)); }} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} className="planner-input" />{error && <p id={errorId} className="mt-1 text-xs text-[var(--danger)]">{error}</p>}</Field>;
  return { check, render };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-semibold text-[var(--foreground)]">{label}<div className="mt-1 font-normal">{children}</div></label>; }

function PlusIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 5v14M5 12h14" strokeWidth="2" strokeLinecap="round" /></svg>; }
function ChevronLeftIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m15 18-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function ChevronRightIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m9 18 6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function LockIcon() { return <svg className="inline h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" strokeWidth="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" strokeWidth="2"/></svg>; }
/** "Team sync", "Team sync and Read", "Team sync, Read and 2 more". */
function clashNames(clashes: PlannerOccurrence[]) {
  const titles = [...new Set(clashes.map((item) => item.title))];
  if (titles.length <= 2) return titles.join(' and ');
  return `${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
}

/** Live warning for an editor draft that overlaps saved items; saving is still allowed. */
function ConflictNotice({ clashes }: { clashes: PlannerOccurrence[] }) {
  if (!clashes.length) return null;
  return <p role="status" className="rounded-xl bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"><WarningIcon /> Clashes with {clashNames(clashes)}. You can still save.</p>;
}

function WarningIcon() { return <svg className="mr-1 inline h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 4.4 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" strokeWidth="2" strokeLinecap="round"/></svg>; }
function CheckIcon() { return <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m5 12 5 5 9-10" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function CalendarIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" strokeWidth="2"/><path d="M8 3v4m8-4v4M3 10h18" strokeWidth="2"/></svg>; }
function TaskIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m5 12 3 3 6-7M13 6h6v14H5v-3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function LogIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5" strokeWidth="2" strokeLinecap="round"/></svg>; }
