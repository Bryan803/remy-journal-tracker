'use client';
import {
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import {
  createPlannerBlock,
  updatePlannerBlock,
  deletePlannerBlock,
  setPlannerBlockException,
} from '@/actions/planner';
import {
  dateKeyFromTimestamp,
  formatCalendarDateKey,
} from '@/lib/calendar-date';
import { isHabitAvailableOnDate } from '@/lib/habits/schedule-rules';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerOccurrence } from '@/types/planner';
import {
  firstPlannerHabitDate,
  planBlockSave,
  type BlockEditScope,
} from '@/lib/planner/block-editor';
import { findDraftConflicts } from '@/lib/planner/conflicts';
import {
  joinTitles,
  type PlannerAutoMove,
} from '@/lib/planner/auto-resolve-notice';
import { Button, Modal, ModalFooter } from '@/components/ui';
import { DateChips } from '@/components/ui/DateChips';
import { ReminderPicker } from './ReminderPicker';
import { useReminderModes } from './useReminderModes';
import {
  BlockConflictPanel,
  originalDateOf,
} from './ConflictPanel';
import {
  settled,
  type ConflictTools,
  type TouchedBlock,
  Field,
  useDurationField,
  unchangedSaved,
  ConflictNotice,
} from './PlannerEditorFields';

export type BlockEditorState = {
  sourceType: 'task' | 'habit';
  sourceId: string;
  title: string;
  weeklyQuota?: number;
  initialDate?: string;
  initialTime?: string;
};

function isHabitBlock(block?: PlannerBlock) {
  return block?.source_type === 'habit' && !block.is_one_off;
}

export function BlockEditor({
  state,
  habit,
  timeZone,
  occurrences,
  breakDays = [],
  selectedDate,
  todayKey,
  occurrence,
  block,
  doneControl,
  conflict,
  autoMove,
  onMoveBack,
  onClose,
  onSaved,
}: {
  state: BlockEditorState;
  habit?: Habit;
  timeZone: string;
  occurrences: PlannerOccurrence[];
  breakDays?: string[];
  selectedDate: string;
  todayKey: string;
  occurrence?: PlannerOccurrence;
  block?: PlannerBlock;
  doneControl?: ReactNode;
  conflict?: ConflictTools;
  autoMove?: PlannerAutoMove;
  onMoveBack?: (move: PlannerAutoMove) => Promise<string | null>;
  onClose: () => void;
  onSaved: (touched?: TouchedBlock) => void;
}) {
  const editing = Boolean(occurrence && block);
  const originalDate = occurrence ? originalDateOf(occurrence) : '';
  const [date, setDate] = useState(state.initialDate ?? selectedDate);
  const [time, setTime] = useState(
    block?.is_all_day ? '09:00' : (state.initialTime ?? '09:00')
  );
  const [duration, setDuration] = useState(
    block?.is_all_day
      ? 30
      : (occurrence?.durationMinutes ?? block?.duration_minutes ?? 30)
  );
  const { allDay, setAllDay, reminders, setReminders, notice } =
    useReminderModes(Boolean(block?.is_all_day), block?.reminder_offsets ?? []);
  const [repeatChoice, setRepeatChoice] = useState<boolean | null>(null);
  const isOneOff =
    repeatChoice ??
    (block
      ? Boolean(block.is_one_off)
      : habit && date
        ? !isHabitAvailableOnDate(habit, date, timeZone)
        : false);
  const repeating = isHabitBlock(block);

  const [weekdays, setWeekdays] = useState<number[]>(
    block?.quota_weekdays ?? []
  );
  const firstDate =
    habit && date && !isOneOff
      ? firstPlannerHabitDate(habit, date, timeZone, weekdays)
      : null;
  const [scope, setScope] = useState<BlockEditScope>('occurrence');
  const [error, setError] = useState<string | null>(null);
  const durationField = useDurationField(duration, setDuration, 1440);
  const [pending, startTransition] = useTransition();
  const isHabit = state.sourceType === 'habit';
  // The done control is the first button in the body; open on the item name instead so a key-up from the opening keypress cannot toggle it.
  const nameRef = useRef<HTMLParagraphElement>(null);
  const draftConflicts = useMemo(
    () =>
      allDay
        ? []
        : findDraftConflicts(
            {
              kind: state.sourceType,
              isBreakDay: isHabit && breakDays.includes(date),
              dateKey: date,
              startTime: time,
              durationMinutes: duration,
              excludeKey: occurrence?.occurrenceKey,
            },
            occurrences
          ),
    [
      allDay,
      breakDays,
      isHabit,
      date,
      duration,
      occurrence?.occurrenceKey,
      occurrences,
      state.sourceType,
      time,
    ]
  );
  const savedConflict =
    !allDay && conflict && editing
      ? unchangedSaved(occurrence, occurrences, { date, time, duration })
      : undefined;
  // A one-time change only moves/resizes this occurrence; reminders and preferred days belong to the whole schedule.
  const seriesFieldsLocked = editing && repeating && scope === 'occurrence';
  const dateLocked = editing && repeating && !isOneOff && scope === 'series';
  // `touched`: the block day(s) the write changes, so an Undo offered for them is withdrawn.
  const run = (
    action: () => Promise<{ error: string | null }>,
    touched?: TouchedBlock
  ) =>
    startTransition(async () => {
      setError(null);
      const result = await settled(action);
      if (result.error) setError(result.error);
      else onSaved(touched);
    });
  const save = () => {
    if (!date) {
      setError('Choose a date.');
      return;
    }
    if (habit && date < dateKeyFromTimestamp(habit.created_at, timeZone)) {
      setError('Choose a date on or after this habit was created.');
      return;
    }
    if (durationField.check(allDay)) {
      try {
        send();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Couldn’t save this block.');
      }
    }
  };
  const send = () => {
    const plan = planBlockSave(
      { type: state.sourceType, id: state.sourceId },
      {
        date,
        time,
        duration,
        reminders,
        weekdays: isOneOff ? [] : weekdays,
        isAllDay: allDay,
        ...(isHabit ? { isOneOff } : {}),
      },
      editing ? { block: block!, originalDate, scope } : undefined
    );
    if (plan.action === 'create')
      return run(() => createPlannerBlock(plan.input));
    if (plan.action === 'update')
      return run(() => updatePlannerBlock(plan.id, plan.input), {
        blockId: plan.id,
        originalDate: null,
      });
    return run(
      () => setPlannerBlockException(plan.id, plan.originalDate, plan.input),
      { blockId: plan.id, originalDate: plan.originalDate }
    );
  };
  const skipOrRemove = () =>
    run(
      () =>
        repeating
          ? setPlannerBlockException(block!.id, originalDate, { skipped: true })
          : deletePlannerBlock(block!.id),
      { blockId: block!.id, originalDate: repeating ? originalDate : null }
    );
  const removeSchedule = () =>
    run(() => deletePlannerBlock(block!.id), {
      blockId: block!.id,
      originalDate: null,
    });
  const title = editing
    ? isHabit
      ? 'Edit habit block'
      : 'Edit work session'
    : isHabit
      ? 'Plan habit time'
      : 'Schedule work session';
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      initialFocusRef={doneControl ? nameRef : undefined}
    >
      <div className="space-y-4">
        <p ref={nameRef} tabIndex={-1} className="font-semibold outline-none">
          {state.title}
        </p>
        {doneControl && (
          <div className="border-b border-[var(--border)] pb-4">
            {doneControl}
          </div>
        )}
        {editing && repeating && (
          <fieldset>
            <legend className="text-sm font-semibold">Apply changes to</legend>
            <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
              {(
                [
                  ['occurrence', 'This time only'],
                  ['series', 'All future times'],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)] ${scope === value ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}
                >
                  <input
                    type="radio"
                    name="block-scope"
                    className="sr-only"
                    checked={scope === value}
                    onChange={() => {
                      setScope(value);
                      if (value === 'occurrence') {
                        setAllDay(Boolean(block?.is_all_day));
                        setRepeatChoice(null);
                      }
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            role="switch"
            className="planner-switch"
            checked={allDay}
            disabled={seriesFieldsLocked}
            onChange={(e) => setAllDay(e.target.checked)}
          />
          All day
        </label>
        {seriesFieldsLocked && (
          <p className="text-xs text-[var(--muted-foreground)]">
            Choose “All future times” to change all-day.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date">
            <input
              type="date"
              value={date}
              disabled={dateLocked}
              onChange={(e) => setDate(e.target.value)}
              className="planner-input disabled:opacity-60"
            />
            {!dateLocked && (
              <div className="mt-2">
                <DateChips
                  todayKey={todayKey}
                  value={date}
                  onSelect={setDate}
                />
              </div>
            )}
            {dateLocked && (
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Every time follows the habit’s schedule.
              </p>
            )}
          </Field>
          {!allDay && (
            <Field label="Start time">
              <input
                type="time"
                step={300}
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="planner-input"
              />
            </Field>
          )}
        </div>
        {!allDay && durationField.render('Duration (minutes)')}
        {!allDay && autoMove && onMoveBack && (
          <AutoMovedPanel
            move={autoMove}
            todayKey={todayKey}
            onMoveBack={onMoveBack}
          />
        )}
        {savedConflict && conflict && (
          <BlockConflictPanel
            occurrence={savedConflict}
            search={conflict.search}
            onAction={conflict.onResolve}
          />
        )}
        {isHabit && (!editing || !repeating || scope === 'series') && (
          <fieldset>
            <legend className="text-sm font-semibold">Plan habit</legend>
            <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
              {(
                [
                  [true, 'Just this day'],
                  [false, "Every day it's due"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={label}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)] ${isOneOff === value ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}
                >
                  <input
                    type="radio"
                    name="habit-repeat"
                    className="sr-only"
                    checked={isOneOff === value}
                    onChange={() => setRepeatChoice(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {editing && repeating && scope === 'series' && isOneOff && (
          <p className="text-sm text-[var(--muted-foreground)]">
            Replaces the repeating plan. Only this day stays.
          </p>
        )}
        {habit && !isOneOff && firstDate && firstDate !== date && (
          <p className="text-sm text-[var(--muted-foreground)]">
            First shows on{' '}
            {formatCalendarDateKey(firstDate, {
              weekday: 'long',
              month: 'short',
              day: 'numeric',
            })}
            .
          </p>
        )}
        {!isOneOff && state.weeklyQuota && (
          <fieldset
            disabled={seriesFieldsLocked}
            className="disabled:opacity-60"
          >
            <legend className="text-sm font-semibold">
              Choose {state.weeklyQuota} preferred weekday
              {state.weeklyQuota === 1 ? '' : 's'}
            </legend>
            <div className="mt-2 grid grid-cols-7 gap-1">
              {[
                'Sunday',
                'Monday',
                'Tuesday',
                'Wednesday',
                'Thursday',
                'Friday',
                'Saturday',
              ].map((label, index) => (
                <label
                  key={index}
                  className={`flex min-h-11 items-center justify-center rounded-lg border text-xs font-semibold ${weekdays.includes(index) ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)]'}`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    aria-label={label}
                    checked={weekdays.includes(index)}
                    onChange={() =>
                      setWeekdays((items) =>
                        items.includes(index)
                          ? items.filter((item) => item !== index)
                          : [...items, index]
                      )
                    }
                  />
                  {label.slice(0, 1)}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              The number of selected days must match this habit’s weekly quota.
            </p>
          </fieldset>
        )}
        <ReminderPicker
          label="Reminders"
          values={reminders}
          onChange={setReminders}
          isAllDay={allDay}
          disabled={seriesFieldsLocked}
        />
        {notice && (
          <p role="status" className="text-xs text-[var(--muted-foreground)]">
            Reminders changed to match this mode. Each mode keeps its own
            choices.
          </p>
        )}
        {seriesFieldsLocked && (
          <p className="text-xs text-[var(--muted-foreground)]">
            Reminders{state.weeklyQuota ? ' and preferred days' : ''} apply to
            every time. Choose “All future times” to change them.
          </p>
        )}
        {!savedConflict && <ConflictNotice clashes={draftConflicts} />}
        {error && (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
        {editing && !isHabit && (
          <p className="text-xs text-[var(--muted-foreground)]">
            Moving or removing this session never changes the task’s due date or
            completion.
          </p>
        )}
      </div>
      <ModalFooter
        danger={
          editing ? (
            <>
              <Button
                variant="danger"
                disabled={pending}
                onClick={skipOrRemove}
              >
                {repeating
                  ? 'Skip this time'
                  : isHabit
                    ? 'Remove from planner'
                    : 'Remove session'}
              </Button>
              {repeating && (
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={removeSchedule}
                >
                  Remove schedule
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button isLoading={pending} onClick={save}>
          {editing ? 'Save changes' : 'Add to planner'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/** The editor panel of a block auto-resolve moved this session: what happened, and the Undo (which pins the block). */
function AutoMovedPanel({
  move,
  todayKey,
  onMoveBack,
}: {
  move: PlannerAutoMove;
  todayKey: string;
  onMoveBack: (move: PlannerAutoMove) => Promise<string | null>;
}) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const because = joinTitles(move.because);
  const back = async () => {
    setBusy(true);
    const failure = await onMoveBack(move).catch(
      () => `Couldn’t undo. ${move.title} stays at ${move.to.startTime}.`
    );
    setBusy(false);
    setError(failure);
  };
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-3"
    >
      <h3
        id={headingId}
        className="flex items-center gap-1.5 text-sm font-bold text-[var(--primary-text)]"
      >
        <span aria-hidden="true">✓</span> Moved automatically
      </h3>
      <p className="mt-1 text-sm text-[var(--foreground)]">
        From {move.from.startTime} to {move.to.startTime}
        {because ? ` because of ${because}` : ''}. Only{' '}
        {move.from.dateKey === todayKey ? 'today’s' : 'this day’s'} occurrence.
      </p>
      <button
        type="button"
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={
          busy
            ? undefined
            : () => {
                void back();
              }
        }
        className="mt-2 flex min-h-11 w-full items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-disabled:cursor-wait"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            Move back to {move.from.startTime}
          </span>
          <span className="block text-xs text-[var(--muted-foreground)]">
            {busy
              ? 'Moving back…'
              : because
                ? `Will clash with ${because} again`
                : 'Puts it back where it was'}
          </span>
        </span>
      </button>
      {error && (
        <p
          role="alert"
          className="mt-2 text-sm font-medium text-[var(--danger)]"
        >
          {error}
        </p>
      )}
    </section>
  );
}
