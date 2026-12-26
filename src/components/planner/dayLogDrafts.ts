import { savePlannerDayLog } from '@/actions/planner';
import type { PlannerLogValue } from '@/types/planner';

const AUTOSAVE_MS = 650;

export interface DayLogDraft {
  dateKey: string;
  values: Record<string, PlannerLogValue>;
  isPrivate: boolean;
  /** Holds edits the server has not accepted yet. */
  dirty: boolean;
  status: 'saving' | 'saved' | 'error';
  message: string;
  /** `updated_at` of the newest server copy this draft builds on; a newer copy replaces a clean draft. */
  savedAt: string;
}

// Kept in memory only (a log can be private), outside the panel so edits outlive closing it. Keyed by log id, so a draft
// shows only where the server returned that log: not to another account, and not while Private is locked.
const drafts = new Map<string, DayLogDraft>();
const timers = new Map<string, number>();
const running = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

const setDraft = (logId: string, draft: DayLogDraft) => {
  drafts.set(logId, draft);
  for (const listener of listeners) listener();
};
const stopTimer = (logId: string) => {
  window.clearTimeout(timers.get(logId));
  timers.delete(logId);
};

export function subscribeDayLogDrafts(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getDayLogDraft = (logId: string | undefined) => (logId ? drafts.get(logId) : undefined);

/** Forgets a log's draft and its pending save (its template was switched, which resets the values). */
export function dropDayLogDraft(logId: string) {
  stopTimer(logId);
  drafts.delete(logId);
  for (const listener of listeners) listener();
}

export function editDayLogDraft(logId: string, edit: Pick<DayLogDraft, 'dateKey' | 'values' | 'isPrivate' | 'savedAt'>) {
  setDraft(logId, { ...edit, dirty: true, status: 'saving', message: '' });
  stopTimer(logId);
  timers.set(logId, window.setTimeout(() => { void saveDayLogDraft(logId); }, AUTOSAVE_MS));
}

/** Saves the log's unsaved edits now, one request at a time; resolves to an error message, or null when nothing is left unsaved. */
export function saveDayLogDraft(logId: string): Promise<string | null> {
  // Without a pending timer, a save that is already running goes on to the newest edits itself.
  stopTimer(logId);
  const active = running.get(logId);
  if (active) return active;
  if (!drafts.get(logId)?.dirty) return Promise.resolve(null);
  const save = saveUntilClean(logId).finally(() => { running.delete(logId); });
  running.set(logId, save);
  return save;
}

async function saveUntilClean(logId: string) {
  for (let sent = drafts.get(logId); sent?.dirty && !timers.has(logId); sent = drafts.get(logId)) {
    if (sent.status !== 'saving') {
      sent = { ...sent, status: 'saving', message: '' };
      setDraft(logId, sent);
    }
    const { data, error } = await savePlannerDayLog(sent.dateKey, sent.values, sent.isPrivate)
      .catch(() => ({ data: null, error: 'Check your connection and try again.' }));
    const latest = drafts.get(logId);
    if (!latest) return null;
    if (error) {
      setDraft(logId, { ...latest, status: 'error', message: error });
      return error;
    }
    const clean = latest === sent;
    setDraft(logId, { ...latest, dirty: !clean, status: clean ? 'saved' : 'saving', savedAt: data?.updated_at ?? latest.savedAt });
  }
  return null;
}
