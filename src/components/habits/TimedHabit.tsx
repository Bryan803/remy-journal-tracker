'use client';

import { useState, useEffect } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { useHabitCompletion } from './useHabitCompletionStore';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { PlayIcon, PauseIcon, StopIcon } from './icons';
import { StatusMark } from '@/components/ui/StatusMark';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

interface TimedHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
  /** Flat row (Home / day list): no bordered card; done rows get a soft wash. */
  flat?: boolean;
  /** Carried row: saves for `dateKey` (the missed day) through the late path. */
  late?: boolean;
}

type TimerState = 'idle' | 'running' | 'paused';

const STORAGE_KEY_PREFIX = 'ramy_timer_';

/** Lets the other mounted copy of this timer (Home renders two) reread the session. */
const TIMER_EVENT = 'ramy-timer-change';

/** While running, `elapsed` is the time counted up to `lastTick`. */
interface StoredTimerState {
  elapsed: number;
  state: TimerState;
  lastTick: number;
}

function readTimer(key: string): StoredTimerState | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    localStorage.removeItem(key);
    return null;
  }
}

const elapsedNow = ({ elapsed, state, lastTick }: StoredTimerState) =>
  state === 'running' ? elapsed + Math.max(0, Math.floor((Date.now() - lastTick) / 1000)) : elapsed;

function writeTimer(key: string, elapsed: number, state: TimerState) {
  localStorage.setItem(key, JSON.stringify({ elapsed, state, lastTick: Date.now() }));
  window.dispatchEvent(new Event(TIMER_EVENT));
}

export function TimedHabit({
  habit,
  completion: suppliedCompletion,
  dateKey,
  onUpdate,
  flat = false,
  late = false,
}: TimedHabitProps) {
  const { completion, isPending, saveError, save, retry, updateNote } = useHabitCompletion(habit, suppliedCompletion, dateKey, onUpdate, late);
  const [timerState, setTimerState] = useState<TimerState>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(completion?.value ?? 0);

  const targetSeconds = habit.target_value ?? 0;
  const activeTargetReached = targetSeconds > 0 && elapsedSeconds >= targetSeconds &&
    (timerState === 'running' || timerState === 'paused' && !saveError);
  const isCompleted = isHabitCompletionComplete(habit, completion) || activeTargetReached;
  const percentage =
    targetSeconds > 0
      ? Math.min((elapsedSeconds / targetSeconds) * 100, 100)
      : 0;

  const storageKey = `${STORAGE_KEY_PREFIX}${habit.id}_${dateKey}`;

  useEffect(() => {
    const sync = () => {
      const stored = readTimer(storageKey);
      setElapsedSeconds(stored ? elapsedNow(stored) : completion?.value ?? 0);
      setTimerState(stored?.state ?? 'idle');
    };
    const hydrationTimer = window.setTimeout(sync, 0);
    window.addEventListener(TIMER_EVENT, sync);

    return () => {
      window.clearTimeout(hydrationTimer);
      window.removeEventListener(TIMER_EVENT, sync);
    };
  }, [storageKey, completion?.value, isPending]);

  useEffect(() => {
    if (timerState !== 'running') return;
    // Read from the clock: a sleeping device skips ticks.
    const interval = setInterval(() => {
      const stored = readTimer(storageKey);
      if (stored) setElapsedSeconds(elapsedNow(stored));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerState, storageKey]);

  const currentElapsed = () => {
    const stored = readTimer(storageKey);
    return stored ? elapsedNow(stored) : elapsedSeconds;
  };

  const handleStart = () => writeTimer(storageKey, currentElapsed(), 'running');

  const handlePause = () => writeTimer(storageKey, currentElapsed(), 'paused');

  const handleStop = () => {
    const elapsedAtStop = currentElapsed();

    // Keep a recoverable paused snapshot until the remote write succeeds. A
    // reload or navigation while the request is in flight must not erase time
    // the user has already tracked.
    writeTimer(storageKey, elapsedAtStop, 'paused');

    save({ completed: elapsedAtStop > 0, value: elapsedAtStop });
  };

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTarget = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);

    if (hrs > 0) {
      return `${hrs}h ${mins}m`;
    }
    return `${mins}m`;
  };

  return (
    <div
      data-testid={`habit-timed-${habit.id}`}
      data-unsaved={timerState === 'running' || undefined}
      className={`habit-row ${
        flat
          ? `rounded-2xl border p-3 ${isCompleted ? 'border-[var(--done-border)] bg-[var(--done-soft)]' : 'border-[var(--border)]'}`
          : `rounded-2xl border p-4 ${
              isCompleted
                ? 'border-[var(--done-border)] bg-[var(--done-soft)]'
                : 'border-[var(--border)] bg-[var(--card)]'
            }`
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            {habit.categories && (
              <span
                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                style={{ backgroundColor: habit.categories.color }}
              />
            )}
            <span className="truncate font-medium text-[var(--card-foreground)]">
              {habit.name}
            </span>
            <StatusMark done={isCompleted} size={22} className="shrink-0" />
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                timerState === 'running'
                  ? 'text-[var(--success)]'
                  : 'text-[var(--card-foreground)]'
              }`}
            >
              {formatTime(elapsedSeconds)}
            </span>
            <span className="text-[var(--muted-foreground)]">
              / {formatTarget(targetSeconds)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {timerState === 'idle' || timerState === 'paused' ? (
            <button
              onClick={handleStart}
              disabled={isPending}
              className="grid h-11 w-11 place-items-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
              aria-label={
                timerState === 'paused' ? 'Resume timer' : 'Start timer'
              }
            >
              <PlayIcon className="h-5 w-5" />
            </button>
          ) : (
            <button
              onClick={handlePause}
              disabled={isPending}
              className="grid h-11 w-11 place-items-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)] transition-colors hover:brightness-95 disabled:opacity-50"
              aria-label="Pause timer"
            >
              <PauseIcon className="h-5 w-5" />
            </button>
          )}
          {(timerState !== 'idle' || elapsedSeconds > 0) && (
            <button
              onClick={handleStop}
              disabled={isPending}
              className="grid h-11 w-11 place-items-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)] transition-colors hover:brightness-95 disabled:opacity-50"
              aria-label="Stop and save timer"
            >
              <StopIcon className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--secondary)]">
        <div
          className={`habit-progress__fill h-full bg-[var(--primary)] ${
            timerState === 'running' ? 'animate-pulse' : ''
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      {saveError && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">Could not save. <button type="button" className="interaction-target min-h-11 font-semibold underline" onClick={retry}>Retry</button></p>}
      <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={updateNote} /></div>
    </div>
  );
}
