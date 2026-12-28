'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadPlannerDayOccurrences } from '@/actions/planner';
import { addCalendarDays, formatCalendarDateKey } from '@/lib/calendar-date';
import { findNextFreeSlot, findTomorrowSlot, type PlannerFreeSlot, type PlannerWorkingHours } from '@/lib/planner/free-slots';
import { minutesFromTime, timeFromMinutes } from '@/lib/planner/time';
import type { PlannerOccurrence } from '@/types/planner';

/** What a free-slot search needs besides the block itself. `now` is the panel's own clock (refreshed every minute). */
export interface PlannerSlotSearch {
  /** The loaded occurrences (the Planner week). */
  items: PlannerOccurrence[];
  workingHours: PlannerWorkingHours;
  timeZone: string;
  todayKey: string;
  /** Last date covered by `items`; a "tomorrow" after it is loaded on demand. */
  loadedThrough: string;
}

type PlannerConflictRequest =
  | { type: 'move'; occurrence: PlannerOccurrence; slot: PlannerFreeSlot }
  | { type: 'skip'; occurrence: PlannerOccurrence }
  | { type: 'tray'; occurrence: PlannerOccurrence };

/** Runs a panel action; resolves to an error message, or null once it succeeded. */
export type PlannerConflictHandler = (request: PlannerConflictRequest) => Promise<string | null>;

type NextDayItems = { status: 'loading' | 'ready' | 'error'; items: PlannerOccurrence[] };

const shortDate = (dateKey: string) => formatCalendarDateKey(dateKey, { weekday: 'short', day: 'numeric', month: 'short' });

/** "today", "tomorrow", or "Thu 10 Dec", relative to the real today. */
export function plannerDayWord(dateKey: string, todayKey: string) {
  if (dateKey === todayKey) return 'today';
  if (dateKey === addCalendarDays(todayKey, 1)) return 'tomorrow';
  return shortDate(dateKey);
}

/** "today", "tomorrow", or "on Thu 10 Dec": reads after a verb ("No free time left …", "Skipped … on Planner"). */
export function plannerDayPhrase(dateKey: string, todayKey: string) {
  const word = plannerDayWord(dateKey, todayKey);
  return word === 'today' || word === 'tomorrow' ? word : `on ${word}`;
}

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function originalDateOf(occurrence: PlannerOccurrence) {
  return occurrence.occurrenceKey.split(':').at(-1) ?? occurrence.dateKey;
}

/** "09:00–10:30" for a timed occurrence. */
export function plannerTimeRange(item: PlannerOccurrence) {
  if (item.isAllDay) return 'All day';
  const start = minutesFromTime(item.startTime ?? '00:00');
  return `${timeFromMinutes(start)}–${timeFromMinutes(start + (item.durationMinutes ?? 0))}`;
}

function sourceLabel(item: PlannerOccurrence) {
  if (item.kind === 'external') return item.provider === 'microsoft' ? 'Outlook' : 'Google';
  return item.kind === 'task' ? 'Task' : item.kind === 'habit' ? 'Habit' : 'Event';
}

function clashesOf(occurrence: PlannerOccurrence, items: PlannerOccurrence[]) {
  const byKey = new Map(items.map((item) => [item.occurrenceKey, item]));
  return (occurrence.conflictsWith ?? []).flatMap((key) => byKey.get(key) ?? []);
}

function slotQuery(occurrence: PlannerOccurrence, items: PlannerOccurrence[], search: PlannerSlotSearch, now: Date) {
  return {
    dateKey: occurrence.dateKey, durationMinutes: occurrence.durationMinutes ?? 0, items,
    excludeKey: occurrence.occurrenceKey, workingHours: search.workingHours, now, timeZone: search.timeZone,
  };
}

function ClashList({ clashes }: { clashes: PlannerOccurrence[] }) {
  return <ul className="mt-1 space-y-1">
    {clashes.map((item) => <li key={item.occurrenceKey} className="flex items-center gap-2 text-sm text-[var(--foreground)]">
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" data-color={item.colorToken} style={{ background: 'var(--planner-color)' }} />
      <span className="min-w-0"><strong className="font-semibold">{item.title}</strong> · {plannerTimeRange(item)} · {sourceLabel(item)}</span>
    </li>)}
  </ul>;
}

function PanelFrame({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  return <section aria-label="Conflict" className="rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-3">
    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--warning)]"><WarningIcon /> {heading}</h3>
    {children}
  </section>;
}

/**
 * One panel action. `disabled`: not available (not focusable). `locked`: another action is running; it stays focusable
 * (aria-disabled) so keyboard focus is not dropped mid-move.
 */
function ActionButton({ label, detail, primary = false, disabled = false, locked = false, busy = false, busyText = 'Moving…', onClick }: { label: string; detail?: string; primary?: boolean; disabled?: boolean; locked?: boolean; busy?: boolean; busyText?: string; onClick?: () => void }) {
  const tone = primary
    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
    : 'border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] enabled:hover:bg-[var(--secondary)]';
  const inert = locked || busy;
  return <button type="button" disabled={disabled} aria-disabled={inert || undefined} aria-busy={busy || undefined} onClick={inert ? undefined : onClick} className={`mt-2 flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--warning-soft)] disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-wait ${tone} ${locked && !busy ? 'opacity-70' : ''}`}>
    <span className="min-w-0 flex-1">
      <span className="block font-semibold">{label}</span>
      {(busy || detail) && <span className={`block text-xs ${primary ? 'text-[color:color-mix(in_srgb,var(--primary-foreground)_80%,transparent)]' : 'text-[var(--muted-foreground)]'}`}>{busy ? busyText : detail}</span>}
    </span>
    {busy ? <BusyIcon /> : !disabled && <ChevronIcon />}
  </button>;
}

/** The current time, refreshed every minute so the offered slots never lie in the past while the panel stays open. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Runs one panel action at a time; keeps the last failed request for "Try again". */
function usePanelRequest(onAction: PlannerConflictHandler) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ request: PlannerConflictRequest; id: string } | null>(null);
  const run = async (id: string, request: PlannerConflictRequest) => {
    setBusy(id);
    // The last error stays up during a retry so a focused "Try again" is not pulled out from under the keyboard.
    const error = await onAction(request).catch(() => 'failed');
    setBusy(null);
    setFailed(error ? { request, id } : null);
  };
  return { busy, failed, run };
}

function failureCopy(request: PlannerConflictRequest) {
  const title = request.occurrence.title;
  if (request.type === 'skip') return `Couldn’t skip ${title}. Nothing changed.`;
  if (request.type === 'tray') return `Couldn’t return ${title} to the tray. Nothing changed.`;
  return `Couldn’t move ${title}. Nothing changed.`;
}

function FailureNote({ failed, onRetry, locked }: { failed: { request: PlannerConflictRequest } | null; onRetry: () => void; locked: boolean }) {
  if (!failed) return null;
  return <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-2 text-sm font-medium text-[var(--danger)]">
    <span>{failureCopy(failed.request)}</span>
    <button type="button" aria-disabled={locked || undefined} onClick={locked ? undefined : onRetry} className="min-h-11 rounded-lg px-1 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Try again</button>
  </div>;
}

/** Loads the day after a block when it lies outside the loaded week (e.g. Sunday's "tomorrow" is next Monday). */
function useNextDayItems(nextDay: string, needed: boolean) {
  const [state, setState] = useState<NextDayItems>(() => ({ status: needed ? 'loading' : 'ready', items: [] }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needed) return;
    let cancelled = false;
    loadPlannerDayOccurrences(nextDay).then(
      (result) => { if (!cancelled) setState(result.error || !result.data ? { status: 'error', items: [] } : { status: 'ready', items: result.data }); },
      () => { if (!cancelled) setState({ status: 'error', items: [] }); },
    );
    return () => { cancelled = true; };
  }, [needed, nextDay, attempt]);
  const retry = () => { setState({ status: 'loading', items: [] }); setAttempt((value) => value + 1); };
  return { ...state, retry };
}

/**
 * The manual conflict panel for a task or habit block that clashes with an event. Moves are per occurrence (this day only).
 * Tasks: next free slot today, the next day, or back to the tray. Habits: next free slot today or skip this day; habits
 * never move to another day.
 */
export function BlockConflictPanel({ occurrence, search, onAction }: { occurrence: PlannerOccurrence; search: PlannerSlotSearch; onAction: PlannerConflictHandler }) {
  const now = useMinuteClock();
  const isTask = occurrence.kind === 'task';
  const nextDay = addCalendarDays(occurrence.dateKey, 1);
  const nextDayNeeded = isTask && nextDay > search.loadedThrough && nextDay >= search.todayKey;
  const nextDayItems = useNextDayItems(nextDay, nextDayNeeded);
  const { busy, failed, run } = usePanelRequest(onAction);

  const sameDay = useMemo(() => findNextFreeSlot(slotQuery(occurrence, search.items, search, now)), [now, occurrence, search]);
  const tomorrow = useMemo(() => {
    if (!isTask || nextDayItems.status !== 'ready') return null;
    const seen = new Set(search.items.map((item) => item.occurrenceKey));
    const items = [...search.items, ...nextDayItems.items.filter((item) => !seen.has(item.occurrenceKey))];
    return findTomorrowSlot({ ...slotQuery(occurrence, items, search, now), preferredStartTime: occurrence.startTime ?? '09:00' });
  }, [isTask, nextDayItems.items, nextDayItems.status, now, occurrence, search]);

  const clashes = clashesOf(occurrence, search.items);
  const length = occurrence.durationMinutes ?? 0;
  const hours = `${search.workingHours.start.slice(0, 5)}–${search.workingHours.end.slice(0, 5)}`;
  const onDay = plannerDayPhrase(occurrence.dateKey, search.todayKey);
  const nextWord = plannerDayWord(nextDay, search.todayKey);
  const fromNow = occurrence.dateKey === search.todayKey ? ', from now' : '';
  const locked = busy !== null;
  const move = (id: string, slot: PlannerFreeSlot) => run(id, { type: 'move', occurrence, slot });

  const sameDayButton = sameDay
    ? <ActionButton primary label={`Move to ${sameDay.startTime}`} detail={`${capitalize(plannerDayWord(occurrence.dateKey, search.todayKey))} · next free ${length} min · within ${hours}`} busy={busy === 'same-day'} locked={locked} onClick={() => move('same-day', sameDay)} />
    : null;
  const tomorrowButton = !isTask ? null
    : nextDayItems.status === 'loading' ? <ActionButton label={`Move to ${nextWord}`} detail={`Finding the next free ${length} min…`} disabled />
    : nextDayItems.status === 'error' ? <ActionButton label={`Check ${nextWord} again`} detail={`Couldn’t load ${nextWord}’s plans.`} locked={locked} onClick={nextDayItems.retry} />
    : tomorrow ? <ActionButton primary={!sameDay} label={`Move to ${nextWord} ${tomorrow.startTime}`} detail={capitalize(shortDate(tomorrow.dateKey))} busy={busy === 'tomorrow'} locked={locked} onClick={() => move('tomorrow', tomorrow)} />
    : <ActionButton label={`Move to ${nextWord}`} detail={nextDay < search.todayKey ? 'That day is over' : `No free ${length} min ${plannerDayPhrase(nextDay, search.todayKey)} either`} disabled />;
  const nothingFree = !sameDay && (!isTask || (nextDayItems.status === 'ready' && !tomorrow));
  const dayOver = occurrence.dateKey < search.todayKey;
  const noRoom = dayOver
    ? `${capitalize(shortDate(occurrence.dateKey))} is over.`
    : nothingFree && isTask ? `No free time left ${onDay} or ${nextWord === 'tomorrow' ? nextWord : `on ${nextWord}`}.` : `No free time left ${onDay}.`;

  return <PanelFrame heading="Clashes with">
    <ClashList clashes={clashes} />
    {!sameDay && <p className="mt-2 text-sm text-[var(--foreground)]">
      <strong className="font-semibold">{noRoom}</strong>
      {!dayOver && <> <span className="text-[var(--muted-foreground)]">Looked for {length} min within {hours}{fromNow}.</span></>}
    </p>}
    {isTask ? <>
      {sameDay ? <>{sameDayButton}{tomorrowButton}</> : <>{tomorrowButton}<ActionButton label="Move to next free slot" detail={`Not available ${onDay}`} disabled /></>}
      <ActionButton label="Back to tray" detail="Unscheduled, nothing is lost" busy={busy === 'tray'} busyText="Returning to the tray…" locked={locked} onClick={() => run('tray', { type: 'tray', occurrence })} />
    </> : <>
      {sameDayButton}
      {occurrence.isOneOff ? <ActionButton label="Back to tray" detail="Unscheduled, nothing is lost" busy={busy === 'tray'} busyText="Returning to the tray…" locked={locked} onClick={() => run('tray', { type: 'tray', occurrence })} /> : <ActionButton label={`Skip ${occurrence.dateKey === search.todayKey ? 'today' : shortDate(occurrence.dateKey)} on Planner`} detail="Hides this day’s block. The habit is unchanged." busy={busy === 'skip'} busyText="Skipping…" locked={locked} onClick={() => run('skip', { type: 'skip', occurrence })} />}
      {!occurrence.isOneOff && (<p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]"><RepeatIcon /> <span><strong className="font-semibold text-[var(--foreground)]">Only this day is moved.</strong> Other days stay put.</span></p>)}
    </>}
    <FailureNote failed={failed} locked={locked} onRetry={() => failed && run(failed.id, failed.request)} />
    <p className="mt-2 text-xs text-[var(--muted-foreground)]">Still safe to save without moving.</p>
  </PanelFrame>;
}

/**
 * The conflict panel for a Remy event or a read-only external event: the event itself never moves; each clashing task or
 * habit block gets its own "Move … to HH:MM" (next free slot on its day, this occurrence only).
 */
export function EventConflictPanel({ occurrence, search, onAction }: { occurrence: PlannerOccurrence; search: PlannerSlotSearch; onAction: PlannerConflictHandler }) {
  const now = useMinuteClock();
  const { busy, failed, run } = usePanelRequest(onAction);
  const clashes = useMemo(() => clashesOf(occurrence, search.items), [occurrence, search.items]);
  const blocks = useMemo(() => clashes.filter((item) => item.kind === 'task' || item.kind === 'habit'), [clashes]);
  const slots = useMemo(
    () => new Map(blocks.map((block) => [block.occurrenceKey, findNextFreeSlot(slotQuery(block, search.items, search, now))])),
    [blocks, now, search],
  );
  const external = occurrence.kind === 'external';
  const provider = occurrence.provider === 'microsoft' ? 'Outlook' : 'Google';
  const intro = external
    ? `${provider} events can’t be moved here.${blocks.length ? ' Move your own items instead.' : ''}`
    : `${occurrence.title} is an event, so it stays where it is.${blocks.length ? ' You can move what’s in its way.' : ''}`;
  const locked = busy !== null;
  return <PanelFrame heading="Clashes with">
    <ClashList clashes={clashes} />
    <p className="mt-2 text-sm text-[var(--foreground)]">{intro}</p>
    {blocks.map((block) => {
      const slot = slots.get(block.occurrenceKey);
      const day = plannerDayWord(block.dateKey, search.todayKey);
      return slot
        ? <ActionButton key={block.occurrenceKey} label={`Move ${block.title} to ${slot.startTime}`} detail={`${capitalize(day)} · next free ${block.durationMinutes ?? 0} min`} busy={busy === block.occurrenceKey} locked={locked} onClick={() => run(block.occurrenceKey, { type: 'move', occurrence: block, slot })} />
        : <ActionButton key={block.occurrenceKey} label={`Move ${block.title}`} detail={`No free time left ${plannerDayPhrase(block.dateKey, search.todayKey)}`} disabled />;
    })}
    <FailureNote failed={failed} locked={locked} onRetry={() => failed && run(failed.id, failed.request)} />
    {!external && <p className="mt-2 text-xs text-[var(--muted-foreground)]">Still safe to save without moving anything.</p>}
  </PanelFrame>;
}

function WarningIcon() { return <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 4.4 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" strokeWidth="2" strokeLinecap="round" /></svg>; }
function ChevronIcon() { return <svg className="h-4 w-4 shrink-0 opacity-70" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m9 18 6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function RepeatIcon() { return <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function BusyIcon() { return <svg className="h-4 w-4 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" className="opacity-25" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>; }
