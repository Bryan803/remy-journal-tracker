'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { recordCompletion } from '@/lib/habits/completions';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { Habit, HabitCompletion } from '@/types/database';

type CompletionIntent = Omit<Parameters<typeof recordCompletion>[0], 'habitId' | 'dateKey'>;
type SaveEntry = {
  confirmed: HabitCompletion | null;
  desired: CompletionIntent | null;
  failed: CompletionIntent | null;
  saving: boolean;
  noteVersion: number;
};

const completionKey = (habitId: string, dateKey: string) => `${habitId}:${dateKey}`;
const completionTimestamp = (row: HabitCompletion | null) => {
  const value = row?.submitted_at ?? row?.completed_at ?? row?.created_at;
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? timestamp : null;
};
const sameIntent = (a: CompletionIntent, b: CompletionIntent) =>
  a.completed === b.completed && a.value === b.value && a.inputText === b.inputText &&
  a.inputImageUrl === b.inputImageUrl && a.completedTime === b.completedTime &&
  a.trackerResponse === b.trackerResponse && a.trackerValue === b.trackerValue && Boolean(a.late) === Boolean(b.late);

/** Mirrors recordCompletion where the client can: a complete entry (habit known) is late when sent with `late` or
 * when it was already late; an incomplete one never is. The server's carried-day rule arrives with its response. */
function optimisticCompletion(habitId: string, dateKey: string, intent: CompletionIntent, previous: HabitCompletion | null, habit?: Habit): HabitCompletion {
  const row: HabitCompletion = {
    id: previous?.id ?? `pending:${completionKey(habitId, dateKey)}`,
    habit_id: habitId,
    completed_date: dateKey,
    created_at: previous?.created_at ?? new Date().toISOString(),
    note: previous?.note ?? null,
    completed: intent.completed,
    value: intent.trackerValue ?? intent.value ?? null,
    input_text: intent.inputText ?? null,
    input_image_url: intent.inputImageUrl ?? null,
    completed_time: intent.completedTime ?? null,
    tracker_response: intent.trackerResponse ?? null,
    completed_late: false,
  };
  const late = intent.late === true || previous?.completed_late === true;
  return late && habit ? { ...row, completed_late: isHabitCompletionComplete(habit, row) } : row;
}

/** A screen owns this store; row lifetimes never own an in-flight write. */
export function createHabitCompletionStore(initial: HabitCompletion[], onUpdate?: (completion: HabitCompletion) => void) {
  let snapshot = initial;
  const entries = new Map<string, SaveEntry>();
  const requestedHabits = new Map<string, Habit>();
  const listeners = new Set<() => void>();
  const publish = (completion: HabitCompletion) => {
    const key = completionKey(completion.habit_id, completion.completed_date);
    snapshot = [...snapshot.filter((row) => completionKey(row.habit_id, row.completed_date) !== key), completion];
    listeners.forEach((listener) => listener());
    onUpdate?.(completion);
  };
  const getEntry = (habitId: string, dateKey: string) => {
    const key = completionKey(habitId, dateKey);
    let entry = entries.get(key);
    if (!entry) {
      entry = { confirmed: snapshot.find((row) => completionKey(row.habit_id, row.completed_date) === key) ?? null, desired: null, failed: null, saving: false, noteVersion: 0 };
      entries.set(key, entry);
    }
    return entry;
  };
  const flush = async (habit: Habit, dateKey: string, entry: SaveEntry) => {
    if (entry.saving) return;
    entry.saving = true;
    while (entry.desired) {
      const sent = entry.desired;
      const noteVersion = entry.noteVersion;
      try {
        const result = await recordCompletion({ habitId: habit.id, dateKey, ...sent });
        if (result.error || !result.data) throw result.error ?? new Error('Could not save.');
        const saved = result.data as HabitCompletion;
        entry.confirmed = noteVersion === entry.noteVersion ? saved : { ...saved, note: entry.confirmed?.note ?? null };
        if (entry.desired && sameIntent(entry.desired, sent)) entry.desired = null;
        // A later tap stays visible while its write follows this one.
        if (!entry.desired) {
          entry.saving = false;
          if (habit.type === 'timed') {
            const storageKey = `ramy_timer_${habit.id}_${dateKey}`;
            try {
              const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
              if (stored?.state === 'paused' && stored.elapsed === sent.value) localStorage.removeItem(storageKey);
            } catch { /* Timer recovery storage may be unavailable. */ }
          }
          publish(entry.confirmed);
        }
      } catch {
        // Retry the latest requested value, including taps made during the failed request.
        entry.failed = entry.desired;
        entry.desired = null;
        entry.saving = false;
        publish(entry.confirmed ?? optimisticCompletion(habit.id, dateKey, { completed: false }, null));
        return;
      }
    }
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    status(habitId: string, dateKey: string) { return entries.get(completionKey(habitId, dateKey)); },
    request(habit: Habit, dateKey: string, intent: CompletionIntent) {
      const entry = getEntry(habit.id, dateKey);
      requestedHabits.set(habit.id, habit);
      entry.desired = intent;
      entry.failed = null;
      // Mark pending before publishing, so all consumers see one consistent snapshot.
      publish(optimisticCompletion(habit.id, dateKey, intent, entry.confirmed, habit));
      void flush(habit, dateKey, entry);
    },
    retry(habit: Habit, dateKey: string) {
      const entry = getEntry(habit.id, dateKey);
      if (entry.failed) this.request(habit, dateKey, entry.failed);
    },
    updateNote(completion: HabitCompletion) {
      const entry = getEntry(completion.habit_id, completion.completed_date);
      entry.noteVersion += 1;
      const baseline = entry.confirmed ?? (entry.desired || entry.failed
        ? optimisticCompletion(completion.habit_id, completion.completed_date, { completed: false }, null)
        : completion);
      entry.confirmed = { ...baseline, id: completion.id, note: completion.note };
      publish(entry.desired ? optimisticCompletion(completion.habit_id, completion.completed_date, entry.desired, entry.confirmed, requestedHabits.get(completion.habit_id)) : entry.confirmed);
    },
    mergeServerRows(rows: HabitCompletion[]) {
      const incoming = rows.filter((row) => {
        const entry = entries.get(completionKey(row.habit_id, row.completed_date));
        if (!entry) return true;
        // Cached ranges and reads started before a write must not replace its intent.
        if (entry.desired || entry.saving) return false;
        const incomingTimestamp = completionTimestamp(row);
        const confirmedTimestamp = completionTimestamp(entry.confirmed);
        if (incomingTimestamp === null || incomingTimestamp <= (confirmedTimestamp ?? -Infinity)) return false;
        // A later write from another device becomes the baseline for subsequent edits/rollback.
        entry.confirmed = row;
        return true;
      });
      const incomingKeys = new Set(incoming.map((row) => completionKey(row.habit_id, row.completed_date)));
      snapshot = [...snapshot.filter((row) => !incomingKeys.has(completionKey(row.habit_id, row.completed_date))), ...incoming];
      listeners.forEach((listener) => listener());
    },
  };
}

export type HabitCompletionStore = ReturnType<typeof createHabitCompletionStore>;
export const HabitCompletionContext = createContext<HabitCompletionStore | null>(null);

export function useHabitCompletionStore(initial: HabitCompletion[], onUpdate?: (completion: HabitCompletion) => void) {
  const [store] = useState(() => createHabitCompletionStore(initial, onUpdate));
  const completions = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { store, completions };
}

/** Follow shared edits until the user changes the field; keep failed submissions editable. */
export function useCompletionDraft(savedValue: string, saveError: boolean) {
  const [draft, setDraft] = useState(savedValue);
  const [seenValue, setSeenValue] = useState(savedValue);
  if (savedValue !== seenValue) {
    setSeenValue(savedValue);
    if (draft === seenValue && !saveError) setDraft(savedValue);
  }
  return [draft, setDraft] as const;
}

/**
 * Detail controls without a list retain the same save semantics in a local store. `late` (a carried row) sends every
 * save, untick included, through recordCompletion's late path for `dateKey`.
 */
export function useHabitCompletion(habit: Habit, completion: HabitCompletion | null, dateKey: string, onUpdate?: (completion: HabitCompletion) => void, late = false) {
  const shared = useContext(HabitCompletionContext);
  const [local] = useState(() => shared ?? createHabitCompletionStore(completion ? [completion] : [], onUpdate));
  const store = shared ?? local;
  const rows = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    if (!shared && completion) store.mergeServerRows([completion]);
  }, [shared, store, completion]);
  const status = store.status(habit.id, dateKey);
  return {
    completion: rows.find((row) => row.habit_id === habit.id && row.completed_date === dateKey) ?? null,
    isPending: Boolean(status?.desired || status?.saving),
    saveError: Boolean(status?.failed),
    save: (intent: CompletionIntent | ((current: HabitCompletion | null) => CompletionIntent)) => {
      const current = store.getSnapshot().find((row) => row.habit_id === habit.id && row.completed_date === dateKey) ?? null;
      const next = typeof intent === 'function' ? intent(current) : intent;
      store.request(habit, dateKey, late ? { ...next, late: true } : next);
    },
    retry: () => store.retry(habit, dateKey),
    updateNote: (next: HabitCompletion) => store.updateNote(next),
  };
}
