'use client';

import { useState, useEffect, useRef, useTransition } from 'react';
import type { Habit, HabitCompletion, Category } from '@/types/database';
import { recordCompletion } from '@/lib/habits/completions';
import { PlayIcon, PauseIcon, StopIcon, CheckCircleIcon } from './icons';

interface TimedHabitProps {
  habit: Habit & { categories?: Category | null };
  completion: HabitCompletion | null;
  date: Date;
  onUpdate?: () => void;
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
  date,
  onUpdate,
}: TimedHabitProps) {
  const [isPending, startTransition] = useTransition();
  const [timerState, setTimerState] = useState<TimerState>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(completion?.value ?? 0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const targetSeconds = habit.target_value ?? 0;
  const isCompleted = elapsedSeconds >= targetSeconds;
  const percentage =
    targetSeconds > 0
      ? Math.min((elapsedSeconds / targetSeconds) * 100, 100)
      : 0;

  const storageKey = `${STORAGE_KEY_PREFIX}${habit.id}_${date.toISOString().split('T')[0]}`;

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
    setTimerState('idle');
    localStorage.removeItem(storageKey);

    startTransition(async () => {
      try {
        await recordCompletion({
          habitId: habit.id,
          date,
          completed: elapsedSeconds >= targetSeconds,
          value: elapsedSeconds,
        });
        onUpdate?.();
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
      className={`p-4 rounded-lg border transition-all ${
        isCompleted
          ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
          : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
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
            <span className="font-medium text-gray-900 dark:text-white truncate">
              {habit.name}
            </span>
            {isCompleted && (
              <CheckCircleIcon className="w-5 h-5 text-green-600 dark:text-green-500 flex-shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`text-2xl font-mono font-semibold ${
                timerState === 'running'
                  ? 'text-green-600 dark:text-green-500'
                  : 'text-gray-900 dark:text-white'
              }`}
            >
              {formatTime(elapsedSeconds)}
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              / {formatTarget(targetSeconds)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {timerState === 'idle' || timerState === 'paused' ? (
            <button
              onClick={handleStart}
              disabled={isPending}
              className="p-3 rounded-full bg-green-100 dark:bg-green-900/30 hover:bg-green-200 dark:hover:bg-green-900/50 disabled:opacity-50 transition-colors"
              aria-label={
                timerState === 'paused' ? 'Resume timer' : 'Start timer'
              }
            >
              <PlayIcon className="w-6 h-6 text-green-700 dark:text-green-400" />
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

      <div className="mt-3 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            timerState === 'running'
              ? 'bg-green-500 animate-pulse'
              : 'bg-green-500'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
