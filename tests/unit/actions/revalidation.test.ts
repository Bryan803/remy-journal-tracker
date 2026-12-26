import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { VIEW_PATHS, revalidateViews } from '@/lib/revalidate-views';
import { recordCompletion, removeCompletion, updateHabitCompletionNote } from '@/lib/habits/completions';
import { createHabit, setHabitsArchived, updateHabit } from '@/actions/habits';
import { createCategory, createDefaultCategories, deleteCategory, updateCategory } from '@/actions/categories';
import { importHabits } from '@/actions/import';
import { addAttachment, deleteJournalEntry, removeAttachment, reorderAttachments, upsertJournalEntry } from '@/actions/journal';
import { createJournalTemplate, deleteJournalTemplate, updateJournalTemplate } from '@/actions/journal-templates';
import { deleteNote, saveNote, setNotePinned, setNoteStatus, updateNoteContent } from '@/actions/notes';
import { deleteQuote, saveQuote, setQuoteEnabled } from '@/actions/quotes';
import { lockPrivate, removePrivacyPin, setPrivacyPin, unlockPrivate } from '@/actions/privacy';
import { deletePrivateItem, makePrivateItemPublic, setPrivateReminderCompleted } from '@/actions/private-items';
import { deleteTask, reorderTasks, setTaskCompleted } from '@/actions/tasks';
import { addTaskItem, deleteTaskItem, updateTaskItem } from '@/actions/task-items';
import { importTaskHistory, purgeTaskHistory, restoreTaskHistory } from '@/actions/task-history';
import { deleteDayTask } from '@/actions/day-tasks';

const db = vi.hoisted(() => ({ error: null as unknown, rows: {} as Record<string, unknown> }));
const USER = 'user-1';
const NOW = new Date('2026-03-10T12:00:00Z');
const TODAY = NOW.toISOString().slice(0, 10);

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: String(Date.now() + 60_000) }), set: vi.fn(), delete: vi.fn() }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: USER } }, error: null }),
      getClaims: async () => ({ data: { claims: { sub: USER } }, error: null }),
    },
    from: (table: string) => query(table),
    rpc: async () => ({ data: true, error: db.error }),
  }),
}));

/** Chainable, awaitable query: every call returns the chain; awaiting it yields the table's row and the shared error. */
function query(table: string): unknown {
  const result = () => ({ data: db.rows[table] ?? { id: `${table}-1`, user_id: USER }, error: db.error });
  const chain: unknown = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') return (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
      return () => chain;
    },
  });
  return chain;
}

const calls = () => vi.mocked(revalidatePath).mock.calls.map(([path, type]) => (type ? `${path}:${type}` : path));
const views = (kind: keyof typeof VIEW_PATHS) => VIEW_PATHS[kind].map((path) => (path.includes('[') ? `${path}:page` : path));
const APP = ['/:layout'];

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(revalidatePath).mockClear();
  db.error = null;
  db.rows = {
    habits: { id: 'habit', user_id: USER, type: 'yes_no', schedule_type: 'daily', schedule_config: {}, created_at: '2024-01-01T00:00:00Z' },
    profiles: { timezone: 'UTC' },
    journal_entries: { id: 'entry', entry_date: TODAY },
    journal_attachments: [],
    privacy_settings: { pin_hash: 'hash', unlock_duration_minutes: 15 },
  };
});

describe('revalidateViews', () => {
  it('refreshes literal paths as-is and dynamic routes as page patterns', () => {
    revalidateViews('habitResults');
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ['/'], ['/habits'], ['/habits/[id]', 'page'], ['/stats'], ['/planner'], ['/day/[date]', 'page'],
    ]);
  });
});

type Case = [name: string, run: () => Promise<unknown>, expected: string[]];

const cases: Case[] = [
  ['recordCompletion', () => recordCompletion({ habitId: 'habit', dateKey: TODAY, completed: true }), views('habitResults')],
  ['updateHabitCompletionNote', () => updateHabitCompletionNote('habit', TODAY, 'note'), views('habitResults')],
  ['removeCompletion', () => removeCompletion('habit', new Date()), views('habitResults')],
  ['createHabit', () => createHabit({ name: 'Walk', type: 'yes_no', schedule_type: 'daily', schedule_config: {} }), APP],
  ['updateHabit', () => updateHabit('habit', { name: 'Walk' }), APP],
  ['setHabitsArchived (archive)', () => setHabitsArchived(['habit'], true), APP],
  ['setHabitsArchived (restore)', () => setHabitsArchived(['habit'], false), APP],
  ['createCategory', () => createCategory({ name: 'Health', color: '#00aa00' }), APP],
  ['updateCategory', () => updateCategory('category', { name: 'Health' }), APP],
  ['deleteCategory', () => deleteCategory('category'), APP],
  ['importHabits', () => { db.rows.habits = []; return importHabits(JSON.stringify([{ name: 'Read', type: 'yes_no', schedule_type: 'daily' }])); }, APP],
  ['upsertJournalEntry', () => upsertJournalEntry(USER, TODAY, 'Hello'), views('journal')],
  ['deleteJournalEntry', () => deleteJournalEntry('entry'), views('journal')],
  ['addAttachment', () => addAttachment('entry', 'image', `${USER}/a.png`), views('journal')],
  ['removeAttachment', () => removeAttachment('attachment'), views('journal')],
  ['reorderAttachments', () => reorderAttachments('entry', ['a', 'b']), views('journal')],
  ['createJournalTemplate', () => createJournalTemplate({ name: 'Morning', content: '' }), views('journalTemplates')],
  ['updateJournalTemplate', () => updateJournalTemplate('template', { name: 'Morning', content: '' }), views('journalTemplates')],
  ['deleteJournalTemplate', () => deleteJournalTemplate('template'), views('journalTemplates')],
  ['saveNote', () => saveNote({ title: 'Idea', body: '', type: 'regular' }), views('notes')],
  ['updateNoteContent', () => updateNoteContent('note', { title: 'Idea', body: 'More' }), views('notes')],
  ['setNoteStatus', () => setNoteStatus('note', 'completed'), views('notes')],
  ['setNotePinned', () => setNotePinned('note', true), views('notes')],
  ['deleteNote', () => deleteNote('note'), views('notes')],
  ['saveQuote', () => saveQuote({ excerpt: 'Onward' }), views('quotes')],
  ['setQuoteEnabled', () => setQuoteEnabled('quote', false), views('quotes')],
  ['deleteQuote', () => deleteQuote('quote'), views('quotes')],
  ['setPrivacyPin', () => setPrivacyPin('1234'), APP],
  ['unlockPrivate', () => unlockPrivate('1234'), APP],
  ['removePrivacyPin', () => removePrivacyPin('1234'), APP],
  ['makePrivateItemPublic', () => makePrivateItemPublic('note', 'note'), APP],
  ['deletePrivateItem', () => deletePrivateItem('journal', 'entry'), APP],
  ['setPrivateReminderCompleted', () => setPrivateReminderCompleted('note', true), views('notes')],
  ['setTaskCompleted', () => setTaskCompleted('task', true), views('tasks')],
  ['deleteTask', () => deleteTask('task'), views('tasks')],
  ['reorderTasks', () => reorderTasks(['task']), views('tasks')],
  ['addTaskItem', () => addTaskItem('task', 'Step'), views('tasks')],
  ['updateTaskItem', () => updateTaskItem('item', { is_done: true }), views('tasks')],
  ['deleteTaskItem', () => deleteTaskItem('item'), views('tasks')],
  ['restoreTaskHistory', () => restoreTaskHistory('history'), views('tasks')],
  ['purgeTaskHistory', () => purgeTaskHistory(), ['/tasks/history']],
  ['importTaskHistory', () => importTaskHistory('[]'), ['/tasks/history']],
  ['deleteDayTask', () => deleteDayTask('day-task'), views('tasks')],
];

describe('mutating actions revalidate the views they change', () => {
  it.each(cases)('%s refreshes its affected paths', async (_name, run, expected) => {
    await run();
    expect(calls()).toEqual(expect.arrayContaining(expected));
  });

  it.each(cases.filter(([name]) => !['reorderAttachments', 'importTaskHistory', 'importHabits'].includes(name)))(
    '%s leaves caches alone when the write fails',
    async (_name, run) => {
      db.error = new Error('write failed');
      await run();
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it('lockPrivate refreshes the whole app', async () => {
    await lockPrivate();
    expect(calls()).toEqual(APP);
  });

  it('createDefaultCategories refreshes the whole app after seeding', async () => {
    db.rows.categories = [];
    await createDefaultCategories();
    expect(calls()).toEqual(APP);
  });

  it('a habit save refreshes home, lists, detail, stats, planner and day pages', async () => {
    await recordCompletion({ habitId: 'habit', dateKey: TODAY, completed: true });
    expect(calls()).toEqual(expect.arrayContaining(['/', '/habits', '/habits/[id]:page', '/stats', '/planner', '/day/[date]:page']));
  });

  it('a habit save that defers view refresh revalidates nothing, so the action response does not re-render the page', async () => {
    const result = await recordCompletion({ habitId: 'habit', dateKey: TODAY, completed: true, deferViewRefresh: true });
    expect(result.error).toBeNull();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('a task change refreshes tasks, history, planner, home, stats and day pages', async () => {
    await setTaskCompleted('task', true);
    expect(calls()).toEqual(expect.arrayContaining(['/', '/tasks', '/tasks/history', '/planner', '/stats', '/day/[date]:page']));
  });

  it('a journal save refreshes the journal list, entry, home, stats and day pages', async () => {
    await upsertJournalEntry(USER, TODAY, 'Hello');
    expect(calls()).toEqual(expect.arrayContaining(['/', '/journal', '/journal/[date]:page', '/stats', '/day/[date]:page']));
  });

  it('a note save refreshes notes and home', async () => {
    await saveNote({ title: 'Idea', body: '', type: 'regular' });
    expect(calls()).toEqual(expect.arrayContaining(['/', '/notes']));
  });
});
