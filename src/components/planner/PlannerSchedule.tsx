'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { localPartsFromTimestamp, minutesFromTime, timeFromMinutes } from '@/lib/planner/time';
import { dropTimeFromPointer, PLANNER_SNAP_MINUTES, snapDeltaMinutes, snapMinutesFromOffset, snapStartMinutes } from '@/lib/planner/drop';
import { DEFAULT_PLANNER_HOUR_HEIGHT } from '@/lib/planner/zoom';
import { layoutPlannerDay, type PlannerBlockSlot, type PlannerDayLayout } from '@/lib/planner/overlap';
import { segmentForDate } from '@/lib/planner/segments';
import type { PlannerOccurrence } from '@/types/planner';
import { StatusMark } from '@/components/ui/StatusMark';
import { LateBadge } from '@/components/ui/LateBadge';
import './planner.css';

/** Smallest block length in pixels along the time axis; the lane packing uses the same value so short blocks never draw over the next one. */
const MIN_BLOCK_PX = { vertical: 28, horizontal: 34 } as const;

interface PlannerScheduleProps {
  dates: string[];
  selectedDate: string;
  todayKey: string;
  orientation: 'vertical' | 'horizontal';
  occurrences: PlannerOccurrence[];
  onSelectDate: (dateKey: string) => void;
  onCreate: (dateKey: string, startTime: string, durationMinutes: number) => void;
  onOpen: (occurrence: PlannerOccurrence) => void;
  onDropItem?: (dateKey: string, startTime: string) => void;
  onReschedule?: (item: PlannerOccurrence, newStartTime: string) => void;
  /** Whether a habit or task block is done; done blocks are drawn muted with a struck-through title. */
  isDone?: (item: PlannerOccurrence) => boolean;
  /** Whole days an occurrence is late (0 = not late); shown as a LateBadge on its card. */
  lateDaysFor?: (item: PlannerOccurrence) => number;
  /** Pixels per hour on the time axis (the zoom level). Drives drawing, lane packing, drag, drop and drag-to-create. */
  hourHeight?: number;
  /** Blocks that were just moved (occurrenceKeys); they are outlined briefly. A new `seq` replays the outline. */
  highlight?: { keys: ReadonlySet<string>; seq: number } | null;
  /** Blocks auto-resolve moved this session (occurrenceKeys); they carry a MOVED tag. */
  autoMovedKeys?: ReadonlySet<string>;
  /** The profile time zone: places the Now line and the opening scroll. Without it the device clock is used. */
  timeZone?: string;
}

/** Minutes since midnight of `date` in `timeZone` (the device's zone when none is given). */
function clockMinutes(date: Date, timeZone?: string) {
  if (!timeZone) return date.getHours() * 60 + date.getMinutes();
  return minutesFromTime(localPartsFromTimestamp(date.toISOString(), timeZone).time);
}

/** Pointer travel (px) below which a press on the grid counts as a click rather than a drag-to-create. */
const CLICK_SLOP_PX = 6;

function HourLabels({ hourHeight, horizontal = false }: { hourHeight: number; horizontal?: boolean }) {
  return <>{Array.from({ length: 24 }, (_, hour) => <span key={hour} className={horizontal ? 'planner-hour-horizontal' : 'planner-hour-label'} style={horizontal ? { left: `${hour * hourHeight}px` } : { top: `${hour * hourHeight}px` }}>{String(hour).padStart(2, '0')}:00</span>)}</>;
}

function OccurrenceCard({ item, dateKey, slot, orientation, hourHeight, onOpen, onReschedule, isDone, lateDaysFor, movedSeq = null, autoMoved = false }: { item: PlannerOccurrence; dateKey: string; slot: PlannerBlockSlot; orientation: 'vertical' | 'horizontal'; hourHeight: number; onOpen: (item: PlannerOccurrence) => void; onReschedule?: (item: PlannerOccurrence, newStartTime: string) => void; isDone?: (item: PlannerOccurrence) => boolean; lateDaysFor?: (item: PlannerOccurrence) => number; movedSeq?: number | null; autoMoved?: boolean }) {
  const segment = segmentForDate(item, dateKey);
  const [dragMinutes, setDragMinutes] = useState<number | null>(null);
  const dragState = useRef<{ pointerId: number; startClient: number; moved: boolean } | null>(null);
  if (!segment) return null;
  const { lane, laneSpan, laneCount } = slot;
  const crossOffset = `calc(${lane / laneCount * 100}% + 2px)`;
  const crossSize = `calc(${laneSpan / laneCount * 100}% - 4px)`;
  const minLength = MIN_BLOCK_PX[orientation];
  // Rescheduling shifts the start minute of the block on its own day; only the first day of a multi-day item is draggable.
  const draggable = Boolean(onReschedule) && !item.isReadOnly && item.kind !== 'external' && dateKey === item.dateKey;
  const shownStart = dragMinutes ?? segment.start;
  const style = orientation === 'vertical'
    ? { top: `${shownStart / 60 * hourHeight}px`, height: `${Math.max(minLength, segment.duration / 60 * hourHeight)}px`, left: crossOffset, width: crossSize }
    : { left: `${shownStart / 60 * hourHeight}px`, width: `${Math.max(minLength, segment.duration / 60 * hourHeight)}px`, top: crossOffset, height: crossSize };
  // Short blocks (< 30 min) have no room for the meta line; the time is kept in the aria-label and title.
  const showMeta = (item.durationMinutes ?? 60) >= 30;
  const startLabel = timeFromMinutes(minutesFromTime(item.startTime ?? '00:00'));
  const onBreak = item.kind === 'habit' && Boolean(item.isBreakDay);
  const conflict = item.hasConflict && !onBreak;
  const metaText = `${dateKey === item.dateKey ? startLabel : 'Continued'}${item.providerLabel ? ` · ${item.provider === 'microsoft' ? 'Outlook' : 'Google'}` : ''}${conflict ? ' · Conflict' : ''}`;
  const cancelDrag = () => { dragState.current = null; setDragMinutes(null); };
  // The browser took the gesture over (a scroll) or the capture was lost: no pointerup follows, so put the card back.
  const dropPointer = (event: React.PointerEvent) => { if (dragState.current?.pointerId === event.pointerId) cancelDrag(); };
  const done = (item.kind === 'habit' || item.kind === 'task') && Boolean(isDone?.(item));
  const lateDays = !onBreak && dateKey === item.dateKey ? Math.floor(lateDaysFor?.(item) ?? 0) : 0;
  const moved = movedSeq !== null;
  // The tag needs the meta line's room; a short block keeps only the outline and the spoken label.
  const showTag = autoMoved && showMeta && dateKey === item.dateKey;
  return <div
    role="button"
    tabIndex={0}
    className={`planner-occurrence planner-${item.kind} ${done ? 'is-done' : ''} ${onBreak ? 'is-on-break' : ''} ${moved ? 'is-moved' : ''} ${dragMinutes !== null ? 'is-dragging' : ''}`}
    data-color={item.colorToken}
    // Alternates the outline animation so a second move of the same block replays it.
    data-replay={moved ? movedSeq % 2 : undefined}
    style={style}
    title={metaText}
    onPointerDown={(event) => {
      event.stopPropagation();
      if (!draggable || dragState.current) return;
      dragState.current = { pointerId: event.pointerId, startClient: orientation === 'vertical' ? event.clientY : event.clientX, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const state = dragState.current;
      if (!state || state.pointerId !== event.pointerId) return;
      const delta = (orientation === 'vertical' ? event.clientY : event.clientX) - state.startClient;
      const snapped = snapDeltaMinutes(delta, hourHeight);
      if (snapped !== 0) state.moved = true;
      setDragMinutes(snapStartMinutes(segment.start + snapped));
    }}
    onPointerUp={(event) => {
      event.stopPropagation();
      const state = dragState.current;
      if (!state || state.pointerId !== event.pointerId) return;
      const moved = state.moved;
      const finalMinutes = dragMinutes;
      dragState.current = null;
      setDragMinutes(null);
      if (moved && onReschedule && finalMinutes !== null && finalMinutes !== segment.start) {
        onReschedule(item, timeFromMinutes(finalMinutes));
      } else if (!moved) {
        onOpen(item);
      }
    }}
    onPointerCancel={dropPointer}
    onLostPointerCapture={dropPointer}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { cancelDrag(); return; }
      if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) { event.preventDefault(); event.stopPropagation(); onOpen(item); }
    }}
    onClick={(event) => { event.stopPropagation(); if (!draggable) onOpen(item); }}
    aria-label={`${item.title}, ${dateKey} at ${startLabel}${item.providerLabel ? `, from ${item.providerLabel}, read only` : ''}${conflict ? ', conflicts with another item' : ''}${done ? ', done' : ''}${onBreak ? ', On break' : ''}${autoMoved ? ', moved automatically' : ''}${lateDays > 0 ? `, late ${lateDays === 1 ? '1 day' : `${lateDays} days`}` : ''}${draggable ? ', drag to reschedule' : ''}`}
  >
    {showTag
      ? <span className="planner-occurrence-heading"><span className="planner-occurrence-title">{item.title}</span><span className="planner-moved-tag" aria-hidden="true">Moved</span></span>
      : <span className="planner-occurrence-title">{item.title}</span>}
    {lateDays > 0 && <span className="block max-w-full"><LateBadge days={lateDays} className="px-1.5 py-0 text-[0.6rem] leading-4" /></span>}
    {showMeta && <span className="planner-occurrence-meta">{dragMinutes !== null ? timeFromMinutes(dragMinutes) : metaText}</span>}
  </div>;
}

function AllDayPill({ item, isDone, onOpen, style }: { item: PlannerOccurrence; isDone?: (item: PlannerOccurrence) => boolean; onOpen: (item: PlannerOccurrence) => void; style?: React.CSSProperties }) {
  const block = item.kind === 'habit' || item.kind === 'task';
  const done = block && Boolean(isDone?.(item));
  const onBreak = item.kind === 'habit' && Boolean(item.isBreakDay);
  return <button type="button" data-color={item.colorToken} style={style}
    className={`planner-all-day-item ${item.kind === 'external' ? 'planner-external' : ''} ${done ? 'is-done' : ''} ${onBreak ? 'is-on-break' : ''}`}
    title={item.title}
    aria-label={`${item.title}, all day${item.endDateKey === item.dateKey ? '' : ` through ${formatCalendarDateKey(item.endDateKey, { month: 'short', day: 'numeric' })}`}${block ? done ? ', done' : ', not done' : ''}${onBreak ? ', On break' : ''}${item.providerLabel ? `, from ${item.providerLabel}, read only` : ''}`}
    onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}
    onClick={(event) => { event.stopPropagation(); onOpen(item); }}>
    {block && <StatusMark done={done} size={20} />}
    <span className="planner-all-day-title">{item.title}</span>
  </button>;
}

function InteractiveTimeGrid({ dateKey, children, orientation, hourHeight, onCreate, onDropItem }: { dateKey: string; children: React.ReactNode; orientation: 'vertical' | 'horizontal'; hourHeight: number; onCreate: (dateKey: string, startTime: string, duration: number) => void; onDropItem?: (dateKey: string, startTime: string) => void }) {
  const startRef = useRef<{ pointerId: number; pixels: number } | null>(null);
  useEffect(() => {
    const cancel = () => { startRef.current = null; };
    window.addEventListener('scroll', cancel, true);
    return () => window.removeEventListener('scroll', cancel, true);
  }, []);
  const cancelPointer = (event: React.PointerEvent) => {
    if (startRef.current?.pointerId === event.pointerId) startRef.current = null;
  };
  const pixelOffset = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return orientation === 'vertical' ? event.clientY - bounds.top : event.clientX - bounds.left;
  };
  return <div
    className={orientation === 'vertical' ? 'planner-time-column' : 'planner-time-row'}
    role="gridcell"
    tabIndex={0}
    aria-label={`Timeline for ${formatCalendarDateKey(dateKey, { weekday: 'long', month: 'long', day: 'numeric' })}. Press Enter to add an event at 06:00.`}
    onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onCreate(dateKey, '06:00', 60); }}
    onDragOver={onDropItem ? (event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; } : undefined}
    onDrop={onDropItem ? (event) => {
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect();
      const { startTime } = dropTimeFromPointer({ clientX: event.clientX, clientY: event.clientY }, { top: bounds.top, left: bounds.left }, orientation, hourHeight);
      onDropItem(dateKey, startTime);
    } : undefined}
    onPointerDown={(event) => {
      if (event.target !== event.currentTarget || startRef.current || event.button !== 0 || event.isPrimary === false) return;
      startRef.current = { pointerId: event.pointerId, pixels: pixelOffset(event) };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerUp={(event) => {
      if (!startRef.current || startRef.current.pointerId !== event.pointerId || event.target !== event.currentTarget) return;
      const startPixels = startRef.current.pixels;
      const endPixels = pixelOffset(event);
      startRef.current = null;
      const from = snapMinutesFromOffset(Math.min(startPixels, endPixels), hourHeight);
      // A click (no real travel) opens the editor with the default hour; a drag covers every 5-minute mark it touched.
      if (Math.abs(endPixels - startPixels) < CLICK_SLOP_PX) { onCreate(dateKey, timeFromMinutes(from), 60); return; }
      const to = snapMinutesFromOffset(Math.max(startPixels, endPixels), hourHeight);
      onCreate(dateKey, timeFromMinutes(from), Math.max(PLANNER_SNAP_MINUTES, to - from + PLANNER_SNAP_MINUTES));
    }}
    onPointerCancel={cancelPointer}
    onLostPointerCapture={cancelPointer}
  >{children}</div>;
}

export function PlannerSchedule({ dates, selectedDate, todayKey, orientation, occurrences, onSelectDate, onCreate, onOpen, onDropItem, onReschedule, isDone, lateDaysFor, hourHeight = DEFAULT_PLANNER_HOUR_HEIGHT, highlight = null, autoMovedKeys, timeZone }: PlannerScheduleProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const timed = useMemo(() => occurrences.filter((item) => !item.isAllDay), [occurrences]);
  const allDay = useMemo(() => occurrences.filter((item) => item.isAllDay), [occurrences]);
  const selectedAllDay = useMemo(
    () => allDay.filter((item) => item.dateKey <= selectedDate && item.endDateKey >= selectedDate),
    [allDay, selectedDate]
  );
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // The time at the leading edge is tracked from scroll events, never read back after a zoom: when
  // the canvas shrinks the browser clamps the live offset before layout effects run, so reading it
  // there would rescale an already-clamped value.
  const scrolledHourHeight = useRef(hourHeight);
  const edgeHours = useRef(0);
  const writeOffset = (scroller: HTMLDivElement, offset: number) => {
    if (orientation === 'vertical') scroller.scrollTop = offset;
    else scroller.scrollLeft = offset;
  };
  const trackScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const scroller = event.currentTarget;
    edgeHours.current = (orientation === 'vertical' ? scroller.scrollTop : scroller.scrollLeft) / scrolledHourHeight.current;
  };
  useEffect(() => {
    const hour = selectedDate === todayKey ? Math.max(0, Math.floor(clockMinutes(new Date(), timeZone) / 60) - 1) : 6;
    const scroller = scrollRef.current;
    if (!scroller) return;
    edgeHours.current = hour;
    writeOffset(scroller, hour * scrolledHourHeight.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orientation, selectedDate, todayKey, timeZone]);
  useLayoutEffect(() => {
    const from = scrolledHourHeight.current;
    scrolledHourHeight.current = hourHeight;
    const scroller = scrollRef.current;
    if (!scroller || from === hourHeight) return;
    writeOffset(scroller, edgeHours.current * hourHeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hourHeight, orientation]);
  const nowMinutes = clockMinutes(now, timeZone);
  const layouts = useMemo(() => {
    const options = { hourHeight, minBlockPx: MIN_BLOCK_PX[orientation] };
    return new Map<string, PlannerDayLayout>(dates.map((dateKey) => [dateKey, layoutPlannerDay(timed, dateKey, options)]));
  }, [dates, hourHeight, orientation, timed]);
  const cardsFor = (dateKey: string) => timed.map((item) => {
    const slot = layouts.get(dateKey)?.get(item.occurrenceKey);
    return slot ? <OccurrenceCard key={`${item.occurrenceKey}:${dateKey}`} item={item} dateKey={dateKey} slot={slot} orientation={orientation} hourHeight={hourHeight} onOpen={onOpen} onReschedule={onReschedule} isDone={isDone} lateDaysFor={lateDaysFor} movedSeq={highlight?.keys.has(item.occurrenceKey) ? highlight.seq : null} autoMoved={autoMovedKeys?.has(item.occurrenceKey) ?? false} /> : null;
  });

  return <section className="planner-schedule" style={{ '--planner-days': dates.length, '--planner-hour': `${hourHeight}px` } as React.CSSProperties} aria-label={`${dates.length === 1 ? 'Day' : 'Weekly'} schedule, ${orientation} time axis`}>
    <div className="planner-day-headings" role="row">
      <div className="planner-time-corner" />
      {dates.map((dateKey) => <button key={dateKey} type="button" onClick={() => onSelectDate(dateKey)} className={`planner-day-heading ${dateKey === selectedDate ? 'is-selected' : ''} ${dateKey === todayKey ? 'is-today' : ''}`} aria-current={dateKey === selectedDate ? 'date' : undefined}>
        <span>{formatCalendarDateKey(dateKey, { weekday: 'short' })}</span><strong>{dateKey.slice(-2)}</strong>
      </button>)}
    </div>
    <div className="planner-mobile-all-day" aria-label={`All-day events for ${formatCalendarDateKey(selectedDate, { month: 'long', day: 'numeric' })}`}>
      <span className="planner-mobile-all-day-label">All day</span>
      <div className="planner-mobile-all-day-list">
        {selectedAllDay.length ? selectedAllDay.map((item) => <AllDayPill key={item.occurrenceKey} item={item} isDone={isDone} onOpen={onOpen} />) : <span className="planner-mobile-all-day-empty">No all-day items</span>}
      </div>
    </div>
    <div className="planner-all-day" aria-label="All-day events">
      <span className="planner-all-day-label">All day</span>
      <div className="planner-all-day-grid">
        {allDay.map((item) => {
          const lastIndex = dates.length - 1;
          const first = Math.max(0, dates.indexOf(item.dateKey));
          const last = Math.min(lastIndex, dates.indexOf(item.endDateKey) < 0 ? lastIndex : dates.indexOf(item.endDateKey));
          if (item.endDateKey < dates[0] || item.dateKey > dates[lastIndex]) return null;
          return <AllDayPill key={item.occurrenceKey} item={item} isDone={isDone} onOpen={onOpen} style={{ gridColumn: `${first + 1} / span ${last - first + 1}` }} />;
        })}
      </div>
    </div>
    <div ref={scrollRef} onScroll={trackScroll} className={`planner-scroll planner-scroll-${orientation}`}>
      {orientation === 'vertical' ? <div className="planner-vertical-canvas" role="grid">
        <div className="planner-time-gutter"><HourLabels hourHeight={hourHeight} /></div>
        {dates.map((dateKey) => <div key={dateKey} className={`planner-date-column ${dateKey === selectedDate ? 'is-selected' : ''}`} data-date={dateKey}>
          <InteractiveTimeGrid dateKey={dateKey} orientation="vertical" hourHeight={hourHeight} onCreate={onCreate} onDropItem={onDropItem}>
            {cardsFor(dateKey)}
            {dateKey === todayKey && <div className="planner-now-line" style={{ top: `${nowMinutes / 60 * hourHeight}px` }}><span>Now</span></div>}
          </InteractiveTimeGrid>
        </div>)}
      </div> : <div className="planner-horizontal-wrap">
        <div className="planner-horizontal-hours"><HourLabels hourHeight={hourHeight} horizontal /></div>
        {dates.map((dateKey) => <div key={dateKey} className={`planner-horizontal-day ${dateKey === selectedDate ? 'is-selected' : ''}`}>
          <button type="button" className="planner-horizontal-label" onClick={() => onSelectDate(dateKey)}>{formatCalendarDateKey(dateKey, { weekday: 'short', day: '2-digit' })}</button>
          <InteractiveTimeGrid dateKey={dateKey} orientation="horizontal" hourHeight={hourHeight} onCreate={onCreate} onDropItem={onDropItem}>
            {cardsFor(dateKey)}
            {dateKey === todayKey && <div className="planner-now-line-horizontal" style={{ left: `${nowMinutes / 60 * hourHeight}px` }}><span>Now</span></div>}
          </InteractiveTimeGrid>
        </div>)}
      </div>}
    </div>
  </section>;
}
