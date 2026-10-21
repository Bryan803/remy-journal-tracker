'use client';

import { useState, useEffect, useRef, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { PlayIcon, PauseIcon, StopIcon } from './icons';
import { StatusMark } from '@/components/ui/StatusMark';
import { HabitEntryNote } from '@/components/entry-notes/HabitEntryNote';

interface TimedHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  dateKey: string;
  onUpdate?: (completion?: HabitCompletion) => void;
}

type TimerState = 'idle' | 'running' | 'paused';

const STORAGE_KEY_PREFIX = 'ramy_timer_';

interface StoredTimerState {
  elapsed: number;
  state: TimerState;
  lastTick: number;
}

export function TimedHabit({
  habit,
  completion,
  dateKey,
  onUpdate,
}: TimedHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [timerState, setTimerState] = useState<TimerState>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(completion?.value ?? 0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const targetSeconds = habit.target_value ?? 0;
  const reachedTarget = elapsedSeconds >= targetSeconds;
  // A session counts as complete once it reaches target, or when the user has stopped and saved it
  // (the saved completion flag allows a shorter-than-target session to still count).
  const isCompleted = reachedTarget || Boolean(completion?.completed);
  const percentage =
    targetSeconds > 0
      ? Math.min((elapsedSeconds / targetSeconds) * 100, 100)
      : 0;

  const storageKey = `${STORAGE_KEY_PREFIX}${habit.id}_${dateKey}`;

  useEffect(() => {
    const stored = localStorage.getItem(storageKey);
    let nextElapsed = completion?.value ?? 0;
    let nextState: TimerState = 'idle';

    if (stored) {
      try {
        const { elapsed, state, lastTick }: StoredTimerState =
          JSON.parse(stored);
        if (state === 'running') {
          const now = Date.now();
          const additionalSeconds = Math.floor((now - lastTick) / 1000);
          nextElapsed = elapsed + additionalSeconds;
          nextState = 'running';
        } else {
          nextElapsed = elapsed;
          nextState = state;
        }
      } catch {
        localStorage.removeItem(storageKey);
      }
    }

    const hydrationTimer = window.setTimeout(() => {
      setElapsedSeconds(nextElapsed);
      setTimerState(nextState);
    }, 0);

    return () => window.clearTimeout(hydrationTimer);
  }, [storageKey, completion?.value]);

  useEffect(() => {
    if (timerState === 'running') {
      intervalRef.current = setInterval(() => {
        setElapsedSeconds((prev) => {
          const newValue = prev + 1;
          localStorage.setItem(
            storageKey,
            JSON.stringify({
              elapsed: newValue,
              state: 'running',
              lastTick: Date.now(),
            })
          );
          return newValue;
        });
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [timerState, storageKey]);

  const handleStart = () => {
    setTimerState('running');
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        elapsed: elapsedSeconds,
        state: 'running',
        lastTick: Date.now(),
      })
    );
  };

  const handlePause = () => {
    setTimerState('paused');
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        elapsed: elapsedSeconds,
        state: 'paused',
        lastTick: Date.now(),
      })
    );
  };

  const handleStop = () => {
    const elapsedAtStop = elapsedSeconds;

    // Keep a recoverable paused snapshot until the remote write succeeds. A
    // reload or navigation while the request is in flight must not erase time
    // the user has already tracked.
    setTimerState('paused');
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        elapsed: elapsedAtStop,
        state: 'paused',
        lastTick: Date.now(),
      })
    );

    startTransition(async () => {
      try {
        const result = await recordCompletion({
          habitId: habit.id,
          dateKey,
          completed: elapsedAtStop > 0,
          value: elapsedAtStop,
        });
        if (result.error) {
          throw result.error;
        }
        localStorage.removeItem(storageKey);
        setTimerState('idle');
        onUpdate?.(result.data as HabitCompletion);
      } catch (error) {
        console.error('Failed to save timer:', error);
      }
    });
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
      className={`rounded-2xl border p-4 transition-all ${
        isCompleted
          ? 'border-[#a8cbb3] bg-[#edf6ee] dark:border-[#4d765c] dark:bg-[#263d2d]'
          : 'border-[var(--border)] bg-[var(--card)]'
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
                  ? 'text-[#4f8a65] dark:text-[#9bc7a9]'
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
              className="rounded-full bg-[#e3eee5] p-3 transition-colors hover:bg-[#d4e7d8] disabled:opacity-50 dark:bg-[#314a3a] dark:hover:bg-[#3c5c48]"
              aria-label={
                timerState === 'paused' ? 'Resume timer' : 'Start timer'
              }
            >
              <PlayIcon className="h-6 w-6 text-[#477760] dark:text-[#b8d8c1]" />
            </button>
          ) : (
            <button
              onClick={handlePause}
              disabled={isPending}
              className="p-3 rounded-full bg-yellow-100 dark:bg-yellow-900/30 hover:bg-yellow-200 dark:hover:bg-yellow-900/50 disabled:opacity-50 transition-colors"
              aria-label="Pause timer"
            >
              <PauseIcon className="w-6 h-6 text-yellow-700 dark:text-yellow-400" />
            </button>
          )}
          {(timerState !== 'idle' || elapsedSeconds > 0) && (
            <button
              onClick={handleStop}
              disabled={isPending}
              className="p-3 rounded-full bg-red-100 dark:bg-red-900/30 hover:bg-red-200 dark:hover:bg-red-900/50 disabled:opacity-50 transition-colors"
              aria-label="Stop and save timer"
            >
              <StopIcon className="w-6 h-6 text-red-700 dark:text-red-400" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e3e1d9] dark:bg-[#3c473e]">
        <div
          className={`h-full transition-all duration-300 ${
            timerState === 'running'
              ? 'bg-[#6c9a7d] animate-pulse'
              : 'bg-[#6c9a7d]'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="mt-3"><HabitEntryNote habitId={habit.id} habitName={habit.name} dateKey={dateKey} completion={completion} onUpdate={onUpdate} /></div>
    </div>
  );
}
