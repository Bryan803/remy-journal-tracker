'use client';

import { Select } from '@/components/ui/Select';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  createPlannerBlock,
  createPlannerCalendar,
  createPlannerEvent,
  deletePlannerBlock,
  deletePlannerCalendar,
  deletePlannerEvent,
  savePlannerDayLog,
  setPlannerBlockException,
  setPlannerCalendarVisibility,
  startPlannerDayLog,
  switchPlannerDayLogTemplate,
  updatePlannerCalendar,
  updatePlannerEvent,
  type PlannerCalendarInput,
  type PlannerBlockInput,
  type PlannerEventInput,
  type PlannerSeriesScope,
} from '@/actions/planner';
import { addCalendarDays, formatCalendarDateKey } from '@/lib/calendar-date';
import { recordCompletion } from '@/lib/habits/completions';
import { completeDayTaskAtTime, setDayTaskCompleted, updateDayTaskProgress } from '@/actions/day-tasks';
import { Button, Modal, ModalFooter } from '@/components/ui';
import { DateChips } from '@/components/ui/DateChips';
import { StatusMark } from '@/components/ui/StatusMark';
import { NumberStepper } from '@/components/ui/NumberStepper';
import { FloatingLayer } from '@/components/ui/FloatingLayer';
import type {
  PlannerCalendar,
  PlannerDayLog,
  PlannerLogField,
  PlannerLogValue,
  PlannerOccurrence,
  PlannerRecurrenceRule,
  PlannerReminderCue,
  PlannerWeekData,
} from '@/types/planner';
import type { Habit } from '@/types/database';
import type { DayTask } from '@/types/database';
import { PlannerSchedule } from './PlannerSchedule';

type Orientation = 'vertical' | 'horizontal';
type PlannerView = 'day' | 'week';
type ToolPanel = 'calendars' | 'tasks' | 'habits' | 'log' | null;

interface PlannerWorkspaceProps {
  initialData: PlannerWeekData;
  reminderCues: PlannerReminderCue[];
  todayKey: string;
  initialOrientation: Orientation;
  initialView: PlannerView;
}

const weekdayCodes = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const colorOptions: Array<{ token: PlannerCalendar['color_token']; label: string }> = [
  { token: 'sage', label: 'Sage' }, { token: 'forest', label: 'Forest' },
  { token: 'sky', label: 'Sky' }, { token: 'blue', label: 'Blue' },
  { token: 'violet', label: 'Violet' }, { token: 'rose', label: 'Rose' },
  { token: 'amber', label: 'Amber' }, { token: 'clay', label: 'Clay' },
];

function dateUrl(pathname: string, dateKey: string, orientation: Orientation, view: PlannerView) {
  return `${pathname}?date=${dateKey}&orientation=${orientation}&view=${view}`;
}

export function PlannerWorkspace({ initialData, reminderCues, todayKey, initialOrientation, initialView }: PlannerWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const orientation = initialOrientation;
  const view = initialView;
  const [eventEditor, setEventEditor] = useState<{ occurrence?: PlannerOccurrence; dateKey: string; startTime: string; duration: number } | null>(null);
  const [blockEditor, setBlockEditor] = useState<{ sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number; initialDate?: string; initialTime?: string } | null>(null);
  const [blockOccurrence, setBlockOccurrence] = useState<PlannerOccurrence | null>(null);
  const [calendarManager, setCalendarManager] = useState(false);
  const [toolPanel, setToolPanel] = useState<ToolPanel>(null);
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
    const originalDate = occurrence.occurrenceKey.split(':').at(-1) ?? occurrence.dateKey;
    if (occurrence.kind === 'task' || occurrence.kind === 'habit') {
      startTransition(async () => {
        const result = await setPlannerBlockException(occurrence.sourceId, originalDate, { startTime: newStartTime, durationMinutes: occurrence.durationMinutes ?? 30 });
        if (!result.error) router.refresh();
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
        const result = await updatePlannerEvent(event.id, {
          title: event.title, calendarId: event.calendar_id, isAllDay: event.is_all_day,
          startDate: occurrence.dateKey, startTime: newStartTime, durationMinutes: occurrence.durationMinutes ?? event.duration_minutes ?? 60,
          allDayDurationDays: event.all_day_duration_days, location: event.location ?? '', notes: event.notes ?? '',
          recurrence: null, reminderOffsets: event.reminder_offsets,
        }, 'series', originalDate);
        if (!result.error) router.refresh();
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
  // Map a habit-block occurrence (sourceId = block id) to its habit, for completing it from the timeline (Task 22).
  const habitForBlock = useMemo(() => {
    const habitsById = new Map(initialData.blockHabits.map((habit) => [habit.id, habit]));
    const blockToHabit = new Map(initialData.blocks.filter((block) => block.habit_id).map((block) => [block.id, block.habit_id as string]));
    return (occurrence: PlannerOccurrence) => {
      const habitId = blockToHabit.get(occurrence.sourceId);
      return habitId ? habitsById.get(habitId) : undefined;
    };
  }, [initialData.blockHabits, initialData.blocks]);

  // Map a task-block occurrence (sourceId = block id) to its day task, for completing it from the timeline.
  const taskForBlock = useMemo(() => {
    const tasksById = new Map(initialData.blockTasks.map((task) => [task.id, task]));
    const blockToTask = new Map(initialData.blocks.filter((block) => block.task_id).map((block) => [block.id, block.task_id as string]));
    return (occurrence: PlannerOccurrence) => {
      const taskId = blockToTask.get(occurrence.sourceId);
      return taskId ? tasksById.get(taskId) : undefined;
    };
  }, [initialData.blockTasks, initialData.blocks]);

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
  const openOccurrence = (occurrence: PlannerOccurrence) => {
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
    <header className="mb-4 flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_10px_30px_rgb(48_61_52_/_0.06)] xl:flex-row xl:items-center xl:justify-between">
      <div>
        <p className="text-sm font-semibold text-[var(--accent)]">Weekly planner</p>
        <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Make space for the whole day</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{view === 'day' ? formatCalendarDateKey(selectedDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : <>{formatCalendarDateKey(initialData.startDateKey, { month: 'long', day: 'numeric' })} – {formatCalendarDateKey(initialData.endDateKey, { month: 'long', day: 'numeric', year: 'numeric' })}</>}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" aria-label={view === 'day' ? 'Previous day' : 'Previous week'} onClick={() => navigate(view === 'day' ? addCalendarDays(selectedDate, -1) : addCalendarDays(initialData.startDateKey, -7))}><ChevronLeftIcon /> <span className="hidden sm:inline">Previous</span></Button>
        <Button variant="secondary" onClick={() => navigate(todayKey)}>Today</Button>
        <Button variant="secondary" aria-label={view === 'day' ? 'Next day' : 'Next week'} onClick={() => navigate(view === 'day' ? addCalendarDays(selectedDate, 1) : addCalendarDays(initialData.startDateKey, 7))}><span className="hidden sm:inline">Next</span> <ChevronRightIcon /></Button>
        <div className="flex rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1" aria-label="Planner range">
          {(['day', 'week'] as const).map((value) => <button key={value} type="button" onClick={() => changeView(value)} aria-pressed={view === value} className={`min-h-11 rounded-lg px-3 text-sm font-semibold capitalize ${view === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{value}</button>)}
        </div>
        <div className="flex rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1" aria-label="Time axis orientation">
          {(['vertical', 'horizontal'] as const).map((value) => <button key={value} type="button" onClick={() => changeOrientation(value)} aria-pressed={orientation === value} className={`min-h-11 rounded-lg px-3 text-sm font-semibold capitalize ${orientation === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{value}</button>)}
        </div>
        <Button onClick={() => setEventEditor({ dateKey: selectedDate, startTime: '09:00', duration: 60 })}><PlusIcon /> Add event</Button>
      </div>
    </header>

    {reminderCues.length > 0 && <section aria-labelledby="planner-cues-heading" className="mb-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-[0_8px_20px_rgb(48_61_52_/_0.05)]">
      <div className="flex flex-wrap items-center gap-2"><BellIcon /><h2 id="planner-cues-heading" className="text-sm font-semibold">Active reminder windows</h2><span className="text-xs text-[var(--muted-foreground)]">Shown until each item ends</span></div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">{reminderCues.map((cue) => <Link key={cue.occurrenceKey} href={cue.href} className="inline-flex min-h-11 min-w-[12rem] items-center justify-between gap-3 rounded-xl bg-[var(--secondary)] px-3 py-2 text-sm"><span className="min-w-0"><span className="block truncate font-semibold">{cue.title}</span><span className="block text-xs text-[var(--muted-foreground)]">{cue.startsAtLabel} · {cue.kind}</span></span><ChevronRightIcon /></Link>)}</div>
    </section>}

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

    <div className="mb-3 grid grid-cols-4 gap-2 xl:hidden">
      <ToolButton label="Calendars" icon={<CalendarIcon />} onClick={() => setToolPanel('calendars')} />
      <ToolButton label="Tasks" icon={<TaskIcon />} onClick={() => setToolPanel('tasks')} />
      <ToolButton label="Habits" icon={<RepeatIcon />} onClick={() => setToolPanel('habits')} />
      <ToolButton label="Day log" icon={<LogIcon />} onClick={() => setToolPanel('log')} />
    </div>

    <div className="grid min-w-0 gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="hidden space-y-3 xl:block xl:sticky xl:top-3 xl:max-h-[calc(100dvh-1.5rem)] xl:overflow-y-auto" aria-label="Planner tools">
        <UtilityRail data={initialData} selectedDate={selectedDate} onDateChange={navigate} onManageCalendars={() => setCalendarManager(true)} onSchedule={(sourceType, sourceId, title, weeklyQuota) => setBlockEditor({ sourceType, sourceId, title, weeklyQuota })} onDragItem={(item) => { draggedItem.current = item; }} onOpenLog={() => setToolPanel('log')} />
      </aside>
      <div className={`min-w-0 ${pending ? 'opacity-65' : ''}`} aria-busy={pending}>
        <PlannerSchedule dates={dates} selectedDate={selectedDate} todayKey={todayKey} orientation={orientation} occurrences={initialData.occurrences} onSelectDate={navigate} onCreate={(dateKey, startTime, duration) => setEventEditor({ dateKey, startTime, duration })} onOpen={openOccurrence} onDropItem={handleTimelineDrop} onReschedule={handleReschedule} renderControl={(occurrence) => {
          if (occurrence.kind === 'task') { const task = taskForBlock(occurrence); return task ? <TaskBlockControl key={occurrence.occurrenceKey} task={task} dateKey={occurrence.dateKey} todayKey={todayKey} onDone={() => router.refresh()} /> : null; }
          const habit = habitForBlock(occurrence); return habit ? <HabitBlockControl key={occurrence.occurrenceKey} habit={habit} dateKey={occurrence.dateKey} todayKey={todayKey} onDone={() => router.refresh()} /> : null;
        }} />
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">Click or drag an empty time slot to create an event, or drag a task/habit from the tray onto the timeline to schedule it. All actions are also available through the keyboard-friendly event form.</p>
      </div>
    </div>

    {eventEditor && <EventEditor key={eventEditor.occurrence?.occurrenceKey ?? `${eventEditor.dateKey}:${eventEditor.startTime}`} openState={eventEditor} data={initialData} onClose={() => setEventEditor(null)} onSaved={() => { setEventEditor(null); router.refresh(); }} />}
    {blockEditor && <BlockEditor key={`${blockEditor.sourceType}:${blockEditor.sourceId}:${blockEditor.initialDate ?? selectedDate}:${blockEditor.initialTime ?? ''}`} state={blockEditor} selectedDate={selectedDate} todayKey={todayKey} onClose={() => setBlockEditor(null)} onSaved={() => { setBlockEditor(null); router.refresh(); }} />}
    {blockOccurrence && <BlockOccurrenceEditor key={blockOccurrence.occurrenceKey} occurrence={blockOccurrence} onClose={() => setBlockOccurrence(null)} onSaved={() => { setBlockOccurrence(null); router.refresh(); }} />}
    <CalendarManager isOpen={calendarManager || toolPanel === 'calendars'} calendars={initialData.calendars} onClose={() => { setCalendarManager(false); setToolPanel(null); }} onChanged={() => router.refresh()} />
    <Modal isOpen={toolPanel === 'tasks'} onClose={() => setToolPanel(null)} title="Tasks"><TaskTray data={initialData} selectedDate={selectedDate} onSchedule={(id, title) => { setToolPanel(null); setBlockEditor({ sourceType: 'task', sourceId: id, title }); }} /></Modal>
    <Modal isOpen={toolPanel === 'habits'} onClose={() => setToolPanel(null)} title="Due habits"><HabitTray data={initialData} onSchedule={(id, title, weeklyQuota) => { setToolPanel(null); setBlockEditor({ sourceType: 'habit', sourceId: id, title, weeklyQuota }); }} /></Modal>
    <Modal isOpen={toolPanel === 'log'} onClose={() => setToolPanel(null)} title="Daily log" size="lg"><DailyLogPanel key={`${selectedDate}:${initialData.dayLog?.updated_at ?? 'new'}`} data={initialData} onChanged={() => router.refresh()} /></Modal>
  </div>;
}
function HabitBlockControl({ habit, dateKey, todayKey, onDone }: { habit: Habit; dateKey: string; todayKey: string; onDone: () => void }) {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [value, setValue] = useState(habit.target_value ?? 1);
  const anchorRef = useRef<HTMLButtonElement>(null);
  // Future days are read-only for results (mirrors assertResultDateEditable on the server).
  const isFuture = dateKey > todayKey;
  const numericTracker = habit.type === 'tracker' && habit.tracker_mode === 'number';
  const usesStepper = habit.type === 'count' || numericTracker;

  const record = (payload: { completed?: boolean; value?: number; trackerValue?: number }) => startTransition(async () => {
    setError(null);
    const result = await recordCompletion({ habitId: habit.id, dateKey, completed: payload.completed ?? true, value: payload.value, trackerValue: payload.trackerValue });
    if (result.error) { setError(result.error.message); return; }
    setDone(true);
    setPopoverOpen(false);
    onDone();
  });

  if (isFuture) return <span className="planner-occurrence-future" title="Future days are read-only">Planned</span>;

  if (usesStepper) {
    return <>
      <button ref={anchorRef} type="button" disabled={pending} aria-label={`Log ${habit.name}`} aria-expanded={popoverOpen} onClick={(event) => { event.stopPropagation(); setPopoverOpen((open) => !open); }} className="planner-occurrence-log">
        <StatusMark done={done} size={20} />
      </button>
      <FloatingLayer anchorRef={anchorRef} open={popoverOpen} onDismiss={() => setPopoverOpen(false)} align="start" className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg">
        <div onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
          <NumberStepper value={value} step={habit.increment_step ?? 1} label={`${habit.name}${habit.target_value ? ` / ${habit.target_value}` : ''}${habit.target_unit ? ` ${habit.target_unit}` : ''}`} ariaLabel={`${habit.name} value`} onCommit={setValue} />
          <div className="mt-2 flex justify-end"><Button type="button" isLoading={pending} onClick={() => record(numericTracker ? { trackerValue: value } : { completed: true, value })}>Log</Button></div>
          {error && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
        </div>
      </FloatingLayer>
    </>;
  }

  // yes/no, timed, and other simple habits complete with a single StatusMark tap.
  return <>
    <button type="button" disabled={pending} aria-pressed={done} aria-label={`Mark ${habit.name} ${done ? 'incomplete' : 'complete'}`} onClick={(event) => { event.stopPropagation(); record({ completed: !done }); }} className="planner-occurrence-log">
      <StatusMark done={done} size={20} />
    </button>
    {error && <span role="alert" className="sr-only">{error}</span>}
  </>;
}


function TaskBlockControl({ task, dateKey, todayKey, onDone }: { task: DayTask; dateKey: string; todayKey: string; onDone: () => void }) {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(Boolean(task.completed_at));
  const [error, setError] = useState<string | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [value, setValue] = useState(task.current_value ?? task.target_value ?? 1);
  const [time, setTime] = useState(task.completed_time?.slice(0, 5) ?? '');
  const anchorRef = useRef<HTMLButtonElement>(null);
  const isFuture = dateKey > todayKey;

  const run = (action: () => Promise<{ error: Error | null }>) => startTransition(async () => {
    setError(null);
    const result = await action();
    if (result.error) { setError(result.error.message); return; }
    setDone(true);
    setPopoverOpen(false);
    onDone();
  });

  if (isFuture) return <span className="planner-occurrence-future" title="Future days are read-only">Planned</span>;

  if (task.type === 'track') {
    return <>
      <button ref={anchorRef} type="button" disabled={pending} aria-label={`Log ${task.name}`} aria-expanded={popoverOpen} onClick={(event) => { event.stopPropagation(); setPopoverOpen((open) => !open); }} className="planner-occurrence-log">
        <StatusMark done={done} size={20} />
      </button>
      <FloatingLayer anchorRef={anchorRef} open={popoverOpen} onDismiss={() => setPopoverOpen(false)} align="start" className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg">
        <div onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
          <NumberStepper value={value} label={`${task.name} / ${task.target_value ?? 1}${task.target_unit ? ` ${task.target_unit}` : ''}`} ariaLabel={`${task.name} value`} onCommit={setValue} />
          <div className="mt-2 flex justify-end"><Button type="button" isLoading={pending} onClick={() => run(() => updateDayTaskProgress(task.id, dateKey, value))}>Log</Button></div>
          {error && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
        </div>
      </FloatingLayer>
    </>;
  }

  if (task.type === 'time') {
    return <>
      <button ref={anchorRef} type="button" disabled={pending} aria-label={`Record time for ${task.name}`} aria-expanded={popoverOpen} onClick={(event) => { event.stopPropagation(); setPopoverOpen((open) => !open); }} className="planner-occurrence-log">
        <StatusMark done={done} size={20} />
      </button>
      <FloatingLayer anchorRef={anchorRef} open={popoverOpen} onDismiss={() => setPopoverOpen(false)} align="start" className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg">
        <div onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} className="flex items-center gap-2">
          <input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-10 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm" />
          <Button type="button" isLoading={pending} disabled={!time} onClick={() => run(() => completeDayTaskAtTime(task.id, dateKey, time))}>Save</Button>
          {error && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
        </div>
      </FloatingLayer>
    </>;
  }

  // yes/no task completes with a single tap.
  return <>
    <button type="button" disabled={pending} aria-pressed={done} aria-label={`Mark ${task.name} ${done ? 'incomplete' : 'complete'}`} onClick={(event) => { event.stopPropagation(); const next = !done; setDone(next); run(() => setDayTaskCompleted(task.id, dateKey, next)); }} className="planner-occurrence-log">
      <StatusMark done={done} size={20} />
    </button>
    {error && <span role="alert" className="sr-only">{error}</span>}
  </>;
}

function ToolButton({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--card)] px-1 text-xs font-semibold text-[var(--foreground)]">{icon}{label}</button>;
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
  return <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_8px_20px_rgb(48_61_52_/_0.05)]"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{title}</h2>{action}</div>{children}</section>;
}

function CalendarVisibility({ calendar }: { calendar: PlannerCalendar }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <label className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm"><input type="checkbox" checked={calendar.is_visible} disabled={pending} onChange={(event) => startTransition(async () => { await setPlannerCalendarVisibility(calendar.id, event.target.checked); router.refresh(); })} /><span className="h-3 w-3 rounded-full" data-color={calendar.color_token} style={{ background: 'var(--planner-color)' }} /><span className="min-w-0 flex-1 truncate">{calendar.name}</span>{calendar.is_private && <LockIcon />}</label>;
}

function TaskTray({ data, selectedDate, onSchedule, onDragItem }: { data: PlannerWeekData; selectedDate: string; onSchedule: (id: string, title: string) => void; onDragItem?: (item: DragItem) => void }) {
  const [tab, setTab] = useState<'due' | 'all'>('due');
  const tasks = tab === 'due' ? data.openTasks.filter((task) => task.task_date <= selectedDate) : data.openTasks;
  return <div className="mt-2"><div className="flex rounded-lg bg-[var(--secondary)] p-1">{([['due', 'Due & carryover'], ['all', 'All open']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setTab(value)} className={`min-h-11 flex-1 rounded-md px-1 text-[11px] font-semibold ${tab === value ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}>{label}</button>)}</div><div className="mt-2 max-h-72 space-y-2 overflow-y-auto">{tasks.length ? tasks.map((task) => <div key={task.id} draggable={Boolean(onDragItem)} onDragStart={onDragItem ? (event) => { onDragItem({ sourceType: 'task', sourceId: task.id, title: task.name }); if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', task.name); } } : undefined} className={`flex items-center gap-2 rounded-lg bg-[var(--secondary)] p-2 ${onDragItem ? 'cursor-grab active:cursor-grabbing' : ''}`}><span className="min-w-0 flex-1 truncate text-xs font-medium">{task.name}</span><button type="button" onClick={() => onSchedule(task.id, task.name)} className="planner-rail-action min-h-11 rounded-lg px-2 text-xs font-semibold text-[var(--primary)]">Schedule</button></div>) : <p className="py-2 text-xs text-[var(--muted-foreground)]">No open tasks here.</p>}</div></div>;
}

function HabitTray({ data, onSchedule, onDragItem }: { data: PlannerWeekData; onSchedule: (id: string, title: string, weeklyQuota?: number) => void; onDragItem?: (item: DragItem) => void }) {
  return <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">{data.dueHabits.length ? data.dueHabits.map((habit) => {
    const weeklyQuota = habit.schedule_type === 'times_per_week' ? Math.max(1, Math.floor((habit.schedule_config as { times?: number }).times ?? 1)) : undefined;
    return <div key={habit.id} draggable={Boolean(onDragItem)} onDragStart={onDragItem ? (event) => { onDragItem({ sourceType: 'habit', sourceId: habit.id, title: habit.name, weeklyQuota }); if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', habit.name); } } : undefined} className={`flex items-center gap-2 rounded-lg bg-[var(--secondary)] p-2 ${onDragItem ? 'cursor-grab active:cursor-grabbing' : ''}`}><span className="min-w-0 flex-1 truncate text-xs font-medium">{habit.name}</span><button type="button" onClick={() => onSchedule(habit.id, habit.name, weeklyQuota)} className="planner-rail-action min-h-11 rounded-lg px-2 text-xs font-semibold text-[var(--primary)]">Plan</button></div>;
  }) : <p className="py-2 text-xs text-[var(--muted-foreground)]">No habits due.</p>}</div>;
}

function EventEditor({ openState, data, onClose, onSaved }: { openState: { occurrence?: PlannerOccurrence; dateKey: string; startTime: string; duration: number }; data: PlannerWeekData; onClose: () => void; onSaved: () => void }) {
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
  const [allDayDays, setAllDayDays] = useState(event?.all_day_duration_days ?? 1);
  const [location, setLocation] = useState(event?.location ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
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
  const [pending, startTransition] = useTransition();
  const draftConflict = useMemo(() => {
    const start = Date.parse(`${date}T${allDay ? '00:00' : time}:00.000Z`);
    const end = allDay ? start + allDayDays * 86_400_000 : start + duration * 60_000;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
    return data.occurrences.some((item) => {
      if (item.kind === 'event' && item.sourceId === event?.id) return false;
      const itemStart = Date.parse(`${item.dateKey}T${item.isAllDay ? '00:00' : item.startTime ?? '00:00'}:00.000Z`);
      const itemEnd = item.isAllDay
        ? Date.parse(`${addCalendarDays(item.endDateKey, 1)}T00:00:00.000Z`)
        : itemStart + (item.durationMinutes ?? 0) * 60_000;
      return start < itemEnd && end > itemStart;
    });
  }, [allDay, allDayDays, data.occurrences, date, duration, event?.id, time]);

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
  const submit = () => startTransition(async () => {
    setError(null);
    const input: PlannerEventInput = { title, calendarId, isAllDay: allDay, startDate: date, startTime: time, durationMinutes: duration, allDayDurationDays: allDayDays, location, notes, recurrence: recurrence(), reminderOffsets: reminders };
    const result = event ? await updatePlannerEvent(event.id, input, scope, originalDate) : await createPlannerEvent(input);
    if (result.error) setError(result.error); else onSaved();
  });
  const remove = () => event && startTransition(async () => {
    const result = await deletePlannerEvent(event.id, scope, originalDate);
    if (result.error) setError(result.error); else onSaved();
  });

  return <Modal isOpen onClose={onClose} title={event ? 'Edit event' : 'New event'} size="xl">
    <div className="space-y-4">
      <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus className="planner-input" /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Calendar"><Select value={calendarId} onChange={(e) => setCalendarId(e.target.value)} className="planner-input">{data.calendars.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}</Select></Field><label className="flex min-h-11 items-center gap-2 pt-6 text-sm font-medium"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All-day event</label></div>
      <div className="grid gap-4 sm:grid-cols-3"><Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="planner-input" /></Field>{allDay ? <Field label="Days"><input type="number" min={1} max={366} value={allDayDays} onChange={(e) => setAllDayDays(Number(e.target.value))} className="planner-input" /></Field> : <><Field label="Start time"><input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className="planner-input" /></Field><Field label="Minutes"><input type="number" min={15} max={2880} step={15} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="planner-input" /></Field></>}</div>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Location"><input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={500} className="planner-input" /></Field><Field label="Repeat"><Select value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)} className="planner-input"><option value="none">Does not repeat</option><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></Select></Field></div>
      {repeat !== 'none' && <fieldset className="rounded-xl border border-[var(--border)] p-3"><legend className="px-1 text-sm font-semibold">Recurrence</legend><div className="grid gap-3 sm:grid-cols-2"><Field label="Every"><div className="flex items-center gap-2"><input type="number" min={1} max={999} value={interval} onChange={(e) => setInterval(Number(e.target.value))} className="planner-input" /><span className="text-sm lowercase">{repeat}</span></div></Field>{(repeat === 'MONTHLY' || repeat === 'YEARLY') && <Field label="Month day (negative counts from end)"><input type="number" min={-31} max={31} value={monthDay} onChange={(e) => setMonthDay(e.target.value ? Number(e.target.value) : '')} className="planner-input" /></Field>}</div>{repeat === 'WEEKLY' && <WeekdayChoices values={weekdays} onChange={setWeekdays} />}<details className="mt-3 rounded-xl bg-[var(--secondary)] p-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Advanced recurrence controls</summary>{repeat !== 'DAILY' && repeat !== 'WEEKLY' && <><p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">Weekdays</p><WeekdayChoices values={weekdays} onChange={setWeekdays} /></>}{repeat === 'YEARLY' && <fieldset className="mt-3"><legend className="text-xs font-semibold text-[var(--muted-foreground)]">Months</legend><div className="mt-2 grid grid-cols-6 gap-1">{Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <label key={month} className={`flex min-h-11 items-center justify-center rounded-lg border text-xs ${months.includes(month) ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}><input type="checkbox" className="sr-only" checked={months.includes(month)} onChange={() => setMonths((items) => items.includes(month) ? items.filter((item) => item !== month) : [...items, month])} />{month}</label>)}</div></fieldset>}<div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label="Ordinal weekday"><Select value={ordinalWeekday} onChange={(event) => setOrdinalWeekday(event.target.value as typeof ordinalWeekday)} className="planner-input"><option value="">None</option>{weekdayCodes.map((day) => <option key={day}>{day}</option>)}</Select></Field><Field label="Ordinal (-5 to 5)"><input type="number" min={-5} max={5} value={ordinal} onChange={(event) => setOrdinal(event.target.value ? Number(event.target.value) : '')} className="planner-input" /></Field><Field label="Set position"><input type="number" min={-366} max={366} value={setPosition} onChange={(event) => setSetPosition(event.target.value ? Number(event.target.value) : '')} className="planner-input" /></Field></div><p className="mt-2 text-xs text-[var(--muted-foreground)]">Negative values count from the end, such as −1 for the last matching weekday.</p></details><div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="Ends"><Select value={endMode} onChange={(e) => setEndMode(e.target.value as typeof endMode)} className="planner-input"><option value="never">Never</option><option value="until">On date</option><option value="count">After occurrences</option></Select></Field>{endMode === 'until' && <Field label="Until"><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="planner-input" /></Field>}{endMode === 'count' && <Field label="Count"><input type="number" min={1} max={10000} value={count} onChange={(e) => setCount(Number(e.target.value))} className="planner-input" /></Field>}</div></fieldset>}
      <fieldset><legend className="text-sm font-semibold">Remind me</legend><div className="mt-2 flex flex-wrap gap-2">{[[0, 'At start'], [10, '10 min'], [30, '30 min'], [60, '1 hour'], [1440, '1 day']].map(([offset, label]) => <label key={offset} className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-xs"><input type="checkbox" checked={reminders.includes(Number(offset))} onChange={() => setReminders((items) => items.includes(Number(offset)) ? items.filter((item) => item !== Number(offset)) : [...items, Number(offset)])} />{label}</label>)}</div></fieldset>
      <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={10000} className="planner-input resize-y" /></Field>
      {event?.recurrence && <Field label="Apply changes to"><Select value={scope} onChange={(e) => setScope(e.target.value as PlannerSeriesScope)} className="planner-input"><option value="occurrence">This occurrence</option><option value="following">This and following</option><option value="series">Entire series</option></Select><p className="mt-1 text-xs text-[var(--muted-foreground)]">Changing the recurrence pattern clears affected future exceptions.</p></Field>}
      {(occurrence?.hasConflict || draftConflict) && <p role="status" className="rounded-xl bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"><WarningIcon /> This overlaps another item. It is still safe to save.</p>}
      {error && <p role="alert" className="rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    </div>
    <ModalFooter className="flex-wrap">{event && <Button type="button" variant="danger" disabled={pending} onClick={remove}>Delete</Button>}<span className="flex-1" /><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="button" isLoading={pending} onClick={submit}>{event ? 'Save changes' : 'Create event'}</Button></ModalFooter>
  </Modal>;
}

function BlockEditor({ state, selectedDate, todayKey, onClose, onSaved }: { state: { sourceType: 'task' | 'habit'; sourceId: string; title: string; weeklyQuota?: number; initialDate?: string; initialTime?: string }; selectedDate: string; todayKey: string; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(state.initialDate ?? selectedDate); const [time, setTime] = useState(state.initialTime ?? '09:00'); const [duration, setDuration] = useState(30); const [reminders, setReminders] = useState<number[]>([]); const [weekdays, setWeekdays] = useState<number[]>([]); const [error, setError] = useState<string | null>(null); const [pending, startTransition] = useTransition();
  return <Modal isOpen onClose={onClose} title={state.sourceType === 'habit' ? 'Plan habit time' : 'Schedule work session'}><div className="space-y-4"><p className="font-semibold">{state.title}</p><div className="grid gap-3 sm:grid-cols-2"><Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="planner-input" /><div className="mt-2"><DateChips todayKey={todayKey} value={date} onSelect={setDate} /></div></Field><Field label="Start time"><input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className="planner-input" /></Field></div><Field label="Duration (minutes)"><input type="number" min={15} max={1440} step={15} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="planner-input" /></Field>{state.weeklyQuota && <fieldset><legend className="text-sm font-semibold">Choose {state.weeklyQuota} preferred weekday{state.weeklyQuota === 1 ? '' : 's'}</legend><div className="mt-2 grid grid-cols-7 gap-1">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((label, index) => <label key={index} className={`flex min-h-11 items-center justify-center rounded-lg border text-xs font-semibold ${weekdays.includes(index) ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}><input type="checkbox" className="sr-only" checked={weekdays.includes(index)} onChange={() => setWeekdays((items) => items.includes(index) ? items.filter((item) => item !== index) : [...items, index])} />{label}</label>)}</div><p className="mt-2 text-xs text-[var(--muted-foreground)]">The number of selected days must match this habit’s weekly quota.</p></fieldset>}<fieldset><legend className="text-sm font-semibold">Reminders</legend><div className="mt-2 flex flex-wrap gap-2">{[[0, 'At start'], [10, '10 min'], [30, '30 min'], [60, '1 hour'], [1440, '1 day']].map(([offset, label]) => <label key={offset} className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-xs"><input type="checkbox" checked={reminders.includes(Number(offset))} onChange={() => setReminders((items) => items.includes(Number(offset)) ? items.filter((item) => item !== Number(offset)) : [...items, Number(offset)])} />{label}</label>)}</div></fieldset>{error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}</div><ModalFooter><Button variant="secondary" onClick={onClose}>Cancel</Button><Button isLoading={pending} onClick={() => startTransition(async () => { const input: PlannerBlockInput = { sourceType: state.sourceType, sourceId: state.sourceId, startDate: date, startTime: time, durationMinutes: duration, reminderOffsets: reminders, quotaWeekdays: weekdays }; const result = await createPlannerBlock(input); if (result.error) setError(result.error); else onSaved(); })}>Add to planner</Button></ModalFooter></Modal>;
}

function BlockOccurrenceEditor({ occurrence, onClose, onSaved }: { occurrence: PlannerOccurrence; onClose: () => void; onSaved: () => void }) {
  const originalDate = occurrence.occurrenceKey.split(':').at(-1) ?? occurrence.dateKey;
  const [date, setDate] = useState(occurrence.dateKey);
  const [time, setTime] = useState((occurrence.startTime ?? '09:00').slice(0, 5));
  const [duration, setDuration] = useState(occurrence.durationMinutes ?? 30);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = () => startTransition(async () => {
    const result = await setPlannerBlockException(occurrence.sourceId, originalDate, { movedDate: date === originalDate ? null : date, startTime: time, durationMinutes: duration });
    if (result.error) setError(result.error); else onSaved();
  });
  const remove = () => startTransition(async () => {
    const result = occurrence.kind === 'habit'
      ? await setPlannerBlockException(occurrence.sourceId, originalDate, { skipped: true })
      : await deletePlannerBlock(occurrence.sourceId);
    if (result.error) setError(result.error); else onSaved();
  });
  const removeSchedule = () => startTransition(async () => {
    const result = await deletePlannerBlock(occurrence.sourceId);
    if (result.error) setError(result.error); else onSaved();
  });
  return <Modal isOpen onClose={onClose} title={occurrence.kind === 'task' ? 'Edit work session' : 'Edit habit block'}><div className="space-y-4"><p className="font-semibold">{occurrence.title}</p><div className="grid gap-3 sm:grid-cols-2"><Field label="Date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="planner-input" /></Field><Field label="Start time"><input type="time" step={900} value={time} onChange={(event) => setTime(event.target.value)} className="planner-input" /></Field></div><Field label="Duration (minutes)"><input type="number" min={15} max={1440} step={15} value={duration} onChange={(event) => setDuration(Number(event.target.value))} className="planner-input" /></Field>{error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}{occurrence.kind === 'task' && <p className="text-xs text-[var(--muted-foreground)]">Moving or removing this session never changes the task’s due date or completion.</p>}</div><ModalFooter className="flex-wrap"><Button variant="danger" disabled={pending} onClick={remove}>{occurrence.kind === 'habit' ? 'Skip this time' : 'Remove session'}</Button>{occurrence.kind === 'habit' && <Button variant="ghost" disabled={pending} onClick={removeSchedule}>Remove schedule</Button>}<span className="flex-1"/><Button variant="secondary" onClick={onClose}>Cancel</Button><Button isLoading={pending} onClick={save}>Save occurrence</Button></ModalFooter></Modal>;
}

function CalendarManager({ isOpen, calendars, onClose, onChanged }: { isOpen: boolean; calendars: PlannerCalendar[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<PlannerCalendar['color_token']>('sage');
  const [isPrivate, setPrivate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<PlannerCalendar['color_token']>('sage');
  const [editPrivate, setEditPrivate] = useState(false);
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
    const result = await operation();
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

  return <Modal isOpen={isOpen} onClose={onClose} title="Calendars" size="lg"><div className="space-y-4">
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
          <Button variant="danger" disabled={pending || calendars.length <= 1} onClick={() => { if (window.confirm(`Delete ${calendar.name}? Its planner events will also be deleted.`)) run(() => deletePlannerCalendar(calendar.id)); }}>Delete</Button>
        </div>
      </>}
    </section>)}</div>
    <fieldset className="rounded-xl bg-[var(--secondary)] p-4"><legend className="px-1 text-sm font-semibold">New calendar</legend><div className="mt-2 space-y-3"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="planner-input" /></Field><Field label="Color"><Select value={color} onChange={(e) => setColor(e.target.value as PlannerCalendar['color_token'])} className="planner-input">{colorOptions.map((item) => <option key={item.token} value={item.token}>{item.label}</option>)}</Select></Field><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} /> Private calendar</label><Button isLoading={pending} onClick={() => run(() => createPlannerCalendar({ name, colorToken: color, isPrivate, position: calendars.length }), () => setName(''))}>Create calendar</Button></div></fieldset>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">{error}</p>}
  </div><ModalFooter><Button variant="secondary" onClick={onClose}>Done</Button></ModalFooter></Modal>;
}

function DailyLogPanel({ data, onChanged }: { data: PlannerWeekData; onChanged?: () => void }) {
  const [log, setLog] = useState<PlannerDayLog | null>(data.dayLog); const [values, setValues] = useState<Record<string, PlannerLogValue>>(data.dayLog?.values ?? {}); const [isPrivate, setPrivate] = useState(data.dayLog?.is_private ?? false); const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle'); const [message, setMessage] = useState(''); const saveQueue = useRef(Promise.resolve()); const hydrated = useRef(false); const [pending, startTransition] = useTransition();
  const started = Boolean(log);
  useEffect(() => {
    if (!started) return; if (!hydrated.current) { hydrated.current = true; return; }
    setStatus('saving');
    const timer = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => { const result = await savePlannerDayLog(data.selectedDateKey, values, isPrivate); if (result.error) { setStatus('error'); setMessage(result.error); } else { setStatus('saved'); setLog(result.data); setMessage(''); } });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [data.selectedDateKey, isPrivate, started, values]);
  if (!log) return <div><p className="text-sm text-[var(--muted-foreground)]">Start with <strong>{data.dayLogTemplate?.name ?? 'Daily log'}</strong>. The fields are snapshotted so later template edits do not change this day.</p>{data.privateLogNotice && <p className="mt-3 rounded-xl bg-[var(--secondary)] p-3 text-sm"><LockIcon /> Private log details remain hidden while Private is locked.</p>}<Button className="mt-4" disabled={!data.dayLogTemplate} isLoading={pending} onClick={() => data.dayLogTemplate && startTransition(async () => { const result = await startPlannerDayLog(data.selectedDateKey, data.dayLogTemplate!.id); if (result.error) { setStatus('error'); setMessage(result.error); } else { setLog(result.data); setValues({}); onChanged?.(); } })}>Start {data.dayLogTemplate?.name ?? 'daily log'}</Button>{message && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{message}</p>}</div>;
  const fields = log.template_snapshot;
  return <div id="daily-log"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{log.template_name}</p><p aria-live="polite" className={`text-xs ${status === 'error' ? 'text-[var(--danger)]' : 'text-[var(--muted-foreground)]'}`}>{status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? `Save error: ${message}` : 'Changes save automatically'}</p></div><label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-sm"><input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} /><LockIcon /> Private</label></div><div className="space-y-4">{fields.map((field) => <LogField key={field.id} field={field} value={values[field.id] ?? (field.type === 'checkbox' ? false : '')} onChange={(value) => setValues((items) => ({ ...items, [field.id]: value }))} />)}</div>{data.logTemplates.length > 1 && <Field label="Switch template"><Select value={log.template_id ?? ''} onChange={async (e) => { const templateId = e.target.value; if (!window.confirm('Switching templates resets this day’s values. Continue?')) return; const result = await switchPlannerDayLogTemplate(data.selectedDateKey, templateId); if (result.error) { setStatus('error'); setMessage(result.error); } else { setLog(result.data); setValues({}); onChanged?.(); } }} className="planner-input"><option value={log.template_id ?? ''}>{log.template_name}</option>{data.logTemplates.filter((item) => item.id !== log.template_id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>}{status === 'error' && <Button variant="secondary" className="mt-3" onClick={() => setValues((items) => ({ ...items }))}>Retry save</Button>}</div>;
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

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-semibold text-[var(--foreground)]">{label}<div className="mt-1 font-normal">{children}</div></label>; }

function PlusIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 5v14M5 12h14" strokeWidth="2" strokeLinecap="round" /></svg>; }
function ChevronLeftIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m15 18-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function ChevronRightIcon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m9 18 6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function LockIcon() { return <svg className="inline h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" strokeWidth="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" strokeWidth="2"/></svg>; }
function WarningIcon() { return <svg className="mr-1 inline h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 4.4 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" strokeWidth="2" strokeLinecap="round"/></svg>; }
function CalendarIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" strokeWidth="2"/><path d="M8 3v4m8-4v4M3 10h18" strokeWidth="2"/></svg>; }
function TaskIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m5 12 3 3 6-7M13 6h6v14H5v-3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function RepeatIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function LogIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5" strokeWidth="2" strokeLinecap="round"/></svg>; }
function BellIcon() { return <svg className="h-4 w-4 text-[var(--accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
