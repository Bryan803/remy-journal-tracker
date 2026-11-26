'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatCalendarDateKey } from '@/lib/calendar-date';
import { minutesFromTime, timeFromMinutes } from '@/lib/planner/time';
import { dropTimeFromPointer, snapDeltaMinutes, snapMinutesFromOffset } from '@/lib/planner/drop';
import type { PlannerOccurrence } from '@/types/planner';
import { LateBadge } from '@/components/ui/LateBadge';
import './planner.css';

const HOUR_HEIGHT = 64;
const DAY_MINUTES = 1440;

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
  /** Optional per-occurrence completion control rendered inside habit and task blocks. */
  renderBlockControl?: (item: PlannerOccurrence) => ReactNode;
  /** Whole days an occurrence is late (0 = not late); shown as a LateBadge on its card. */
  lateDaysFor?: (item: PlannerOccurrence) => number;
}

function segmentForDate(item: PlannerOccurrence, dateKey: string) {
  if (item.isAllDay || item.dateKey > dateKey || item.endDateKey < dateKey) return null;
  const start = item.dateKey === dateKey ? minutesFromTime(item.startTime ?? '00:00') : 0;
  const originalStart = minutesFromTime(item.startTime ?? '00:00');
  const totalEnd = originalStart + (item.durationMinutes ?? 0);
  const dayOffset = Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${item.dateKey}T00:00:00Z`)) / 86_400_000);
  const end = Math.min(DAY_MINUTES, totalEnd - dayOffset * DAY_MINUTES);
  return end > start ? { start, duration: end - start } : null;
}

function HourLabels({ horizontal = false }: { horizontal?: boolean }) {
  return <>{Array.from({ length: 24 }, (_, hour) => <span key={hour} className={horizontal ? 'planner-hour-horizontal' : 'planner-hour-label'} style={horizontal ? { left: `${hour * HOUR_HEIGHT}px` } : { top: `${hour * HOUR_HEIGHT}px` }}>{String(hour).padStart(2, '0')}:00</span>)}</>;
}

function OccurrenceCard({ item, dateKey, orientation, onOpen, onReschedule, renderBlockControl, lateDaysFor }: { item: PlannerOccurrence; dateKey: string; orientation: 'vertical' | 'horizontal'; onOpen: (item: PlannerOccurrence) => void; onReschedule?: (item: PlannerOccurrence, newStartTime: string) => void; renderBlockControl?: (item: PlannerOccurrence) => ReactNode; lateDaysFor?: (item: PlannerOccurrence) => number }) {
  const segment = segmentForDate(item, dateKey);
  const [dragMinutes, setDragMinutes] = useState<number | null>(null);
  const dragState = useRef<{ pointerId: number; startClient: number; moved: boolean } | null>(null);
  if (!segment) return null;
  const laneCount = item.laneCount ?? 1;
  const lane = item.lane ?? 0;
  // Rescheduling shifts the start minute of the block on its own day; only the first day of a multi-day item is draggable.
  const draggable = Boolean(onReschedule) && !item.isReadOnly && item.kind !== 'external' && dateKey === item.dateKey;
  const shownStart = dragMinutes ?? segment.start;
  const style = orientation === 'vertical'
    ? { top: `${shownStart / 60 * HOUR_HEIGHT}px`, height: `${Math.max(28, segment.duration / 60 * HOUR_HEIGHT)}px`, left: `calc(${lane / laneCount * 100}% + 2px)`, width: `calc(${100 / laneCount}% - 4px)` }
    : { left: `${shownStart / 60 * HOUR_HEIGHT}px`, width: `${Math.max(34, segment.duration / 60 * HOUR_HEIGHT)}px`, top: `calc(${lane / laneCount * 100}% + 2px)`, height: `calc(${100 / laneCount}% - 4px)` };
  // Short blocks (< 30 min) have no room for the meta line; the time is kept in the aria-label and title.
  const showMeta = (item.durationMinutes ?? 60) >= 30;
  const metaText = `${dateKey === item.dateKey ? item.startTime : 'Continued'}${item.providerLabel ? ` · ${item.provider === 'microsoft' ? 'Outlook' : 'Google'}` : ''}${item.hasConflict ? ' · Conflict' : ''}`;
  const cancelDrag = () => { dragState.current = null; setDragMinutes(null); };
  const clampStart = (minutes: number) => Math.max(0, Math.min(1440 - 15, Math.round(minutes / 15) * 15));
  const blockControl = (item.kind === 'habit' || item.kind === 'task') && dateKey === item.dateKey ? renderBlockControl?.(item) : null;
  const lateDays = dateKey === item.dateKey ? Math.floor(lateDaysFor?.(item) ?? 0) : 0;
  return <div
    role="button"
    tabIndex={0}
    className={`planner-occurrence planner-${item.kind} ${dragMinutes !== null ? 'is-dragging' : ''}`}
    data-color={item.colorToken}
    style={style}
    title={metaText}
    onPointerDown={(event) => {
      event.stopPropagation();
      if (!draggable) return;
      dragState.current = { pointerId: event.pointerId, startClient: orientation === 'vertical' ? event.clientY : event.clientX, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const state = dragState.current;
      if (!state || state.pointerId !== event.pointerId) return;
      const delta = (orientation === 'vertical' ? event.clientY : event.clientX) - state.startClient;
      const snapped = snapDeltaMinutes(delta);
      if (snapped !== 0) state.moved = true;
      setDragMinutes(clampStart(segment.start + snapped));
    }}
    onPointerUp={(event) => {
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
    onKeyDown={(event) => {
      if (event.key === 'Escape') { cancelDrag(); return; }
      if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) { event.preventDefault(); event.stopPropagation(); onOpen(item); }
    }}
    onClick={(event) => { event.stopPropagation(); if (!draggable && event.target === event.currentTarget) onOpen(item); }}
    aria-label={`${item.title}, ${dateKey} at ${item.startTime}${item.providerLabel ? `, from ${item.providerLabel}, read only` : ''}${item.hasConflict ? ', conflicts with another item' : ''}${lateDays > 0 ? `, late ${lateDays === 1 ? '1 day' : `${lateDays} days`}` : ''}${draggable ? ', drag to reschedule' : ''}`}
  >
    <span className="planner-occurrence-title">{item.title}</span>
    {lateDays > 0 && <span className="block max-w-full"><LateBadge days={lateDays} className="px-1.5 py-0 text-[0.6rem] leading-4" /></span>}
    {showMeta && <span className="planner-occurrence-meta">{dragMinutes !== null ? timeFromMinutes(dragMinutes) : metaText}</span>}
    {/* Pointer and Enter/Space on the control (or inside its popover) stay out of the card and the timeline under it. */}
    {blockControl && <span className="planner-occurrence-control" onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>{blockControl}</span>}
  </div>;
}

function InteractiveTimeGrid({ dateKey, children, orientation, onCreate, onDropItem }: { dateKey: string; children: React.ReactNode; orientation: 'vertical' | 'horizontal'; onCreate: (dateKey: string, startTime: string, duration: number) => void; onDropItem?: (dateKey: string, startTime: string) => void }) {
  const startRef = useRef<number | null>(null);
  const offset = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const pixels = orientation === 'vertical' ? event.clientY - bounds.top : event.clientX - bounds.left;
    return snapMinutesFromOffset(pixels);
  };
  return <div
    className={orientation === 'vertical' ? 'planner-time-column' : 'planner-time-row'}
    role="gridcell"
    tabIndex={0}
    aria-label={`Timeline for ${formatCalendarDateKey(dateKey, { weekday: 'long', month: 'long', day: 'numeric' })}. Press Enter to add an event at 06:00.`}
    onKeyDown={(event) => { if (event.key === 'Enter') onCreate(dateKey, '06:00', 60); }}
    onDragOver={onDropItem ? (event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; } : undefined}
    onDrop={onDropItem ? (event) => {
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect();
      const { startTime } = dropTimeFromPointer({ clientX: event.clientX, clientY: event.clientY }, { top: bounds.top, left: bounds.left }, orientation);
      onDropItem(dateKey, startTime);
    } : undefined}
    onPointerDown={(event) => { startRef.current = offset(event); event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerUp={(event) => {
      if (startRef.current === null) return;
      const end = offset(event);
      const start = Math.min(startRef.current, end);
      const moved = Math.abs(end - startRef.current);
      onCreate(dateKey, timeFromMinutes(start), moved < 15 ? 60 : Math.max(15, moved + 15));
      startRef.current = null;
    }}
  >{children}</div>;
}

export function PlannerSchedule({ dates, selectedDate, todayKey, orientation, occurrences, onSelectDate, onCreate, onOpen, onDropItem, onReschedule, renderBlockControl, lateDaysFor }: PlannerScheduleProps) {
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
  useEffect(() => {
    const hour = selectedDate === todayKey ? Math.max(0, new Date().getHours() - 1) : 6;
    if (scrollRef.current) {
      if (orientation === 'vertical') scrollRef.current.scrollTop = hour * HOUR_HEIGHT;
      else scrollRef.current.scrollLeft = hour * HOUR_HEIGHT;
    }
  }, [orientation, selectedDate, todayKey]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return <section className="planner-schedule" style={{ '--planner-days': dates.length } as React.CSSProperties} aria-label={`${dates.length === 1 ? 'Day' : 'Weekly'} schedule, ${orientation} time axis`}>
    <div className="planner-day-headings" role="row">
      <div className="planner-time-corner" />
      {dates.map((dateKey) => <button key={dateKey} type="button" onClick={() => onSelectDate(dateKey)} className={`planner-day-heading ${dateKey === selectedDate ? 'is-selected' : ''} ${dateKey === todayKey ? 'is-today' : ''}`} aria-current={dateKey === selectedDate ? 'date' : undefined}>
        <span>{formatCalendarDateKey(dateKey, { weekday: 'short' })}</span><strong>{dateKey.slice(-2)}</strong>
      </button>)}
    </div>
    <div className="planner-mobile-all-day" aria-label={`All-day events for ${formatCalendarDateKey(selectedDate, { month: 'long', day: 'numeric' })}`}>
      <span className="planner-mobile-all-day-label">All day</span>
      <div className="planner-mobile-all-day-list">
        {selectedAllDay.length ? selectedAllDay.map((item) => <button
          key={item.occurrenceKey}
          type="button"
          data-color={item.colorToken}
          className={`planner-all-day-item ${item.kind === 'external' ? 'planner-external' : ''}`}
          onClick={() => onOpen(item)}
        >
          {item.title}<span className="sr-only">, all day through {item.endDateKey}</span>
        </button>) : <span className="planner-mobile-all-day-empty">No all-day items</span>}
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
          return <button key={item.occurrenceKey} type="button" data-color={item.colorToken} className={`planner-all-day-item ${item.kind === 'external' ? 'planner-external' : ''}`} style={{ gridColumn: `${first + 1} / span ${last - first + 1}` }} onClick={() => onOpen(item)}>{item.title}<span className="sr-only">, all day through {item.endDateKey}{item.providerLabel ? `, from ${item.providerLabel}, read only` : ''}</span></button>;
        })}
      </div>
    </div>
    <div ref={scrollRef} className={`planner-scroll planner-scroll-${orientation}`}>
      {orientation === 'vertical' ? <div className="planner-vertical-canvas" role="grid">
        <div className="planner-time-gutter"><HourLabels /></div>
        {dates.map((dateKey) => <div key={dateKey} className={`planner-date-column ${dateKey === selectedDate ? 'is-selected' : ''}`} data-date={dateKey}>
          <InteractiveTimeGrid dateKey={dateKey} orientation="vertical" onCreate={onCreate} onDropItem={onDropItem}>
            {timed.map((item) => <OccurrenceCard key={`${item.occurrenceKey}:${dateKey}`} item={item} dateKey={dateKey} orientation="vertical" onOpen={onOpen} onReschedule={onReschedule} renderBlockControl={renderBlockControl} lateDaysFor={lateDaysFor} />)}
            {dateKey === todayKey && <div className="planner-now-line" style={{ top: `${nowMinutes / 60 * HOUR_HEIGHT}px` }}><span>Now</span></div>}
          </InteractiveTimeGrid>
        </div>)}
      </div> : <div className="planner-horizontal-wrap">
        <div className="planner-horizontal-hours"><HourLabels horizontal /></div>
        {dates.map((dateKey) => <div key={dateKey} className={`planner-horizontal-day ${dateKey === selectedDate ? 'is-selected' : ''}`}>
          <button type="button" className="planner-horizontal-label" onClick={() => onSelectDate(dateKey)}>{formatCalendarDateKey(dateKey, { weekday: 'short', day: '2-digit' })}</button>
          <InteractiveTimeGrid dateKey={dateKey} orientation="horizontal" onCreate={onCreate} onDropItem={onDropItem}>
            {timed.map((item) => <OccurrenceCard key={`${item.occurrenceKey}:${dateKey}`} item={item} dateKey={dateKey} orientation="horizontal" onOpen={onOpen} onReschedule={onReschedule} renderBlockControl={renderBlockControl} lateDaysFor={lateDaysFor} />)}
            {dateKey === todayKey && <div className="planner-now-line-horizontal" style={{ left: `${nowMinutes / 60 * HOUR_HEIGHT}px` }}><span>Now</span></div>}
          </InteractiveTimeGrid>
        </div>)}
      </div>}
    </div>
  </section>;
}
