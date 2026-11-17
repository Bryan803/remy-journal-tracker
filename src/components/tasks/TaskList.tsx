'use client';

import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
  type Announcements, type DragEndEvent, type Modifier, type UniqueIdentifier,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TaskRow, type TaskRowProps } from '@/components/tasks/TaskRow';
import { getListTaskStatus, type ListTask } from '@/lib/tasks/list';

export interface TaskListProps {
  tasks: ListTask[];
  todayKey: string;
  timeZone: string;
  /** Accessible name of the list. */
  label: string;
  onToggle: (task: ListTask, done: boolean) => void;
  onOpen: (task: ListTask) => void;
  breakDays?: ReadonlySet<string>;
  /** Ids of rows still being saved. */
  pendingIds?: ReadonlySet<string>;
  /**
   * Makes the list reorderable: each saved row gets a drag handle, and a finished move reports every
   * row id in its new order. Leave it out for a list that keeps its order.
   */
  onReorder?: (orderedIds: string[]) => void;
  /** Handles stay in place but cannot start a move (the list is mid-save and its order would be out of date). */
  reorderLocked?: boolean;
  /** The list shows only part of the tasks, so a move would be ambiguous: handles are hidden and a hint is shown. */
  filterActive?: boolean;
}

const LIST = 'divide-y divide-[color-mix(in_srgb,var(--border)_70%,transparent)]';

/** A ruled list of task rows, in the order given. With `onReorder` the rows can be dragged into a new order. */
export function TaskList(props: TaskListProps) {
  const { tasks, label, onReorder, filterActive = false } = props;
  if (onReorder && !filterActive) return <SortableTaskList {...props} onReorder={onReorder} />;
  return (
    <>
      {onReorder && <p className="px-2 pb-1 pt-1.5 text-xs leading-5 text-[var(--muted-foreground)]">Clear the filter to reorder</p>}
      <ul aria-label={label} className={LIST}>
        {tasks.map((task) => <TaskRow key={task.id} {...rowProps(props, task)} />)}
      </ul>
    </>
  );
}

function rowProps({ todayKey, timeZone, onToggle, onOpen, breakDays, pendingIds }: TaskListProps, task: ListTask): TaskRowProps {
  return {
    task,
    status: getListTaskStatus(task, todayKey, timeZone),
    todayKey,
    breakDays,
    pending: pendingIds?.has(task.id),
    onToggle: (done) => onToggle(task, done),
    onOpen: () => onOpen(task),
  };
}

/** Rows only ever move up and down. */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

const INSTRUCTIONS = { draggable: 'Press Space to pick up a task, use the arrow keys to move it, press Space again to drop it, or press Escape to cancel.' };

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia?.(REDUCED_MOTION);
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}
const reducedMotionSnapshot = () => Boolean(window.matchMedia?.(REDUCED_MOTION).matches);
const serverReducedMotionSnapshot = () => false;

function SortableTaskList(props: TaskListProps & { onReorder: (orderedIds: string[]) => void }) {
  const { tasks, label, pendingIds, onReorder, reorderLocked = false } = props;
  const dndId = useId();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, serverReducedMotionSnapshot);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const ids = useMemo(() => tasks.map((task) => task.id), [tasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Where the lifted row was last announced. dnd-kit reports "over itself" straight after pick-up, which
  // would otherwise replace the pick-up announcement before a screen reader has spoken it.
  const announcedOver = useRef<UniqueIdentifier | null>(null);
  const announcements = useMemo((): Announcements => {
    const name = (id: UniqueIdentifier) => tasks.find((task) => task.id === id)?.name ?? 'Task';
    const place = (id: UniqueIdentifier) => `${ids.indexOf(String(id)) + 1} of ${ids.length}`;
    return {
      onDragStart: ({ active }) => {
        announcedOver.current = active.id;
        return `Picked up ${name(active.id)}. Position ${place(active.id)}.`;
      },
      onDragOver: ({ active, over }) => {
        if (!over || over.id === announcedOver.current) return undefined;
        announcedOver.current = over.id;
        return `${name(active.id)} moved to position ${place(over.id)}.`;
      },
      onDragEnd: ({ active, over }) => `${name(active.id)} dropped${over ? ` at position ${place(over.id)}` : ''}.`,
      onDragCancel: ({ active }) => `Reordering cancelled. ${name(active.id)} is back at position ${place(active.id)}.`,
    };
  }, [tasks, ids]);

  const finish = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  };

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[verticalOnly]}
      accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
      onDragStart={({ active }) => setActiveId(active.id)}
      onDragEnd={finish}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul aria-label={label} className={LIST}>
          {tasks.map((task) => (
            <SortableRow
              key={task.id}
              row={rowProps(props, task)}
              saved={!pendingIds?.has(task.id)}
              locked={reorderLocked}
              lifted={activeId === task.id}
              reducedMotion={reducedMotion}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

const HANDLE = 'flex h-11 w-11 shrink-0 touch-none select-none items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] motion-reduce:transition-none';
// The lifted row sits on the card surface, above its neighbours; the hairline keeps its edge readable in dark themes.
const LIFTED = 'relative z-10 rounded-xl bg-[var(--card)] shadow-lg ring-1 ring-[var(--border)]';

interface SortableRowProps {
  row: TaskRowProps;
  /** False while the row is still being created: it holds its place but has no handle. */
  saved: boolean;
  locked: boolean;
  lifted: boolean;
  reducedMotion: boolean;
}

function SortableRow({ row, saved, locked, lifted, reducedMotion }: SortableRowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: row.task.id,
    disabled: locked || !saved,
    // Under reduced motion rows jump to their new place: no slide while sorting and none on drop.
    transition: reducedMotion ? null : { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    animateLayoutChanges: reducedMotion ? () => false : undefined,
  });

  const handle = saved ? (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Reorder ${row.task.name}`}
      className={`${HANDLE} ${locked ? 'cursor-default' : lifted ? 'cursor-grabbing text-[var(--foreground)]' : 'cursor-grab hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'}`}
    >
      <GripIcon />
    </button>
  ) : (
    // Same footprint as a handle, so the name does not re-wrap when the row is saved and gets one.
    <span aria-hidden="true" className="h-11 w-11 shrink-0" />
  );

  return (
    <TaskRow
      {...row}
      dragHandle={handle}
      rowRef={setNodeRef}
      rowStyle={{ transform: CSS.Translate.toString(transform), transition }}
      rowClassName={lifted ? LIFTED : ''}
    />
  );
}

function GripIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M3 5.5h10M3 10.5h10" />
    </svg>
  );
}
