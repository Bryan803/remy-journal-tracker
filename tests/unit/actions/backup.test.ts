import { beforeEach, expect, it, vi } from 'vitest';
import { buildBackup, importBackupChunk, removeReplacedBackupRows } from '@/actions/backup';
import { parseBackup } from '@/lib/backup/schema';

const mocks = vi.hoisted(() => ({ unlocked: false, user: '00000000-0000-4000-8000-000000000001' as string | null, rows: {} as Record<string, any[]>, filters: vi.fn(), from: vi.fn(), insert: vi.fn(), upsert: vi.fn(), remove: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => mocks.unlocked }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: mocks.user } } }) }, from: mocks.from, rpc: mocks.rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const id = '00000000-0000-4000-8000-000000000002';
beforeEach(() => {
  vi.clearAllMocks(); mocks.unlocked = false; mocks.user = '00000000-0000-4000-8000-000000000001'; mocks.rows = {};
  mocks.from.mockImplementation((table: string) => {
    const chain: any = { select: vi.fn(() => chain), eq: vi.fn((...args) => { mocks.filters(...args); return chain; }), order: vi.fn(() => chain), range: vi.fn(async () => ({ data: mocks.rows[table] ?? [], error: null })),
      insert: mocks.insert, upsert: mocks.upsert, delete: vi.fn(() => { mocks.remove(table); return chain; }), in: vi.fn(() => chain), then: (resolve: any) => Promise.resolve({ error: null }).then(resolve),
    };
    return chain;
  });
  mocks.insert.mockResolvedValue({ error: null }); mocks.upsert.mockResolvedValue({ error: null }); mocks.rpc.mockResolvedValue({ data: 1, error: null });
});

it('Merge skips existing IDs; Replace updates only caller-owned rows after confirmation', async () => {
  const existing = { id, user_id: mocks.user, name: 'Old', color: '#fff' };
  mocks.rows.categories = [existing];
  const incoming = { ...existing, name: 'Edited' };
  const input = { section: 'categories' as const, table: 'categories', rows: [incoming] };
  expect(await importBackupChunk({ ...input, mode: 'merge' })).toEqual({ imported: 0, skipped: 1, error: null });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect((await importBackupChunk({ ...input, mode: 'replace' })).error).toContain('confirm');
  expect(await importBackupChunk({ ...input, mode: 'replace', confirmation: 'categories' })).toEqual({ imported: 1, skipped: 0, error: null });
  expect(mocks.upsert).toHaveBeenCalledWith([incoming], { onConflict: 'id' });
});
it('rejects foreign parent references and unowned removal IDs without writing', async () => {
  const result = await importBackupChunk({ section: 'habit_completions', table: 'habit_completions', rows: [{ id, habit_id: id, completed_date: '2026-09-30', completed: true }], mode: 'merge' });
  expect(result.error).toContain('not yours');
  expect((await removeReplacedBackupRows({ section: 'categories', table: 'categories', ids: [id], confirmation: 'categories' })).error).toContain('unowned');
  expect(mocks.insert).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled();
});
it('overwrites supplied user_id, rejects locked private writes, and protects referenced rows', async () => {
  const note = { id, user_id: '00000000-0000-4000-8000-000000000099', title: 'Note', body: '', type: 'regular' };
  expect((await importBackupChunk({ section: 'notes', table: 'notes', rows: [note], mode: 'merge' })).error).toBeNull();
  expect(mocks.insert).toHaveBeenCalledWith([{ ...note, user_id: mocks.user }]);
  expect((await importBackupChunk({ section: 'notes', table: 'notes', rows: [{ ...note, is_private: true }], mode: 'merge' })).error).toContain('Unlock');
  mocks.rows.categories = [{ id, name: 'Keep', color: '#fff' }];
  mocks.rows.habits = [{ id, category_id: id }];
  expect((await removeReplacedBackupRows({ section: 'categories', table: 'categories', ids: [id], confirmation: 'categories' })).error).toContain('referenced by habits');
  expect(mocks.remove).not.toHaveBeenCalled();
});
it('uses the atomic history replacement RPC and rejects malformed/anonymous writes', async () => {
  const row = { id, name: 'Task', source: 'backlog', action: 'deleted', snapshot: {}, created_at: '2026-09-30T00:00:00Z' };
  expect((await importBackupChunk({ section: 'task_history', table: 'task_history', rows: [row], mode: 'replace', confirmation: 'task_history' })).error).toBeNull();
  expect(mocks.rpc).toHaveBeenCalledWith('replace_task_history', { p_rows: [{ ...row, user_id: mocks.user }] });
  expect((await importBackupChunk({ section: 'notes', table: 'privacy_settings', rows: [], mode: 'merge' })).error).toBe('Unknown section/table');
  mocks.user = null;
  expect((await importBackupChunk({ section: 'notes', table: 'notes', rows: [], mode: 'merge' })).error).toBe('Unauthorized');
});
it('removes only explicitly confirmed, visible owner IDs after replacement', async () => {
  mocks.rows.notes = [{ id, title: 'Old note', body: '', type: 'regular' }];
  expect(await removeReplacedBackupRows({ section: 'notes', table: 'notes', ids: [id], confirmation: 'notes' })).toEqual({ removed: 1, error: null });
  expect(mocks.remove).toHaveBeenCalledWith('notes');
  expect(mocks.filters).toHaveBeenCalledWith('user_id', mocks.user);
  mocks.remove.mockClear(); mocks.rows.notes[0].is_private = true;
  expect((await removeReplacedBackupRows({ section: 'notes', table: 'notes', ids: [id], confirmation: 'notes' })).error).toContain('private');
  expect(mocks.remove).not.toHaveBeenCalled();
});
it('excludes private rows and their attachments while locked, even if requested', async () => {
  mocks.rows.journal_entries = [{ id, entry_date: '2026-09-30', content_markdown: 'secret', is_private: true }];
  mocks.rows.journal_attachments = [{ id, entry_id: id, type: 'image', url: 'owner/image.jpg', position: 0 }];
  const result = await buildBackup({ sections: ['journal'], includePrivate: true });
  expect(result.error).toBeNull();
  expect(parseBackup(result.data!).sections.journal).toEqual({ journal_entries: [], journal_attachments: [] });
  expect(mocks.filters).toHaveBeenCalledWith('journal_entries.user_id', mocks.user);
});
it('includes private rows only when unlocked and requested, and only selected sections', async () => {
  mocks.unlocked = true;
  mocks.rows.notes = [{ id, title: 'Private', body: 'Keep me', type: 'regular', is_private: true }];
  const result = await buildBackup({ sections: ['notes'], includePrivate: true });
  expect(Object.keys(parseBackup(result.data!).sections)).toEqual(['notes']);
  expect(parseBackup(result.data!).sections.notes!.notes).toHaveLength(1);
  expect(parseBackup((await buildBackup({ sections: ['notes'], includePrivate: false })).data!).sections.notes!.notes).toHaveLength(0);
});
it('rejects anonymous requests and never exports unlisted settings secrets', async () => {
  mocks.rows.profiles = [{ id: mocks.user, timezone: 'Asia/Jakarta', pin_hash: 'do not export' }];
  expect((await buildBackup({ sections: ['settings'], includePrivate: false })).data).not.toContain('pin_hash');
  mocks.user = null;
  expect((await buildBackup({ sections: ['notes'], includePrivate: false })).error).toBe('Unauthorized');
});

const other = '00000000-0000-4000-8000-000000000003';
it('exports and restores all-day one-off blocks, and defaults old backups in Merge and Replace', async () => {
  const row = { id, user_id: mocks.user, source_type: 'habit', habit_id: other, start_date: '2026-12-28', start_time: '00:00:00', duration_minutes: 1440, is_all_day: true, is_one_off: true };
  mocks.rows = { habits: [{ id: other }], planner_blocks: [row] };
  const result = await buildBackup({ sections: ['planner'], includePrivate: false });
  expect(result.error).toBeNull();
  const exported = parseBackup(result.data!).sections.planner!.planner_blocks[0];
  expect(exported).toEqual(row);
  expect((await importBackupChunk({ section: 'planner', table: 'planner_blocks', rows: [exported], mode: 'replace', confirmation: 'planner' })).error).toBeNull();
  expect(mocks.upsert).toHaveBeenLastCalledWith([row], { onConflict: 'id' });

  const old = { id, ...Object.fromEntries(Object.entries(row).filter(([field]) => !['is_all_day', 'is_one_off'].includes(field))) };
  for (const mode of ['merge', 'replace'] as const) {
    mocks.rows.planner_blocks = mode === 'merge' ? [] : [row];
    expect((await importBackupChunk({ section: 'planner', table: 'planner_blocks', rows: [old], mode, confirmation: 'planner' })).error).toBeNull();
    expect((mode === 'merge' ? mocks.insert : mocks.upsert).mock.calls.at(-1)![0]).toEqual([{ ...old, is_all_day: false, is_one_off: false }]);
  }
});

it('nulls a day_tasks.source_task_id whose task is absent, and keeps one that exists', async () => {
  const row = { id, name: 'D', task_date: '2026-09-30', type: 'yes_no', source_task_id: other };
  expect((await importBackupChunk({ section: 'day_tasks', table: 'day_tasks', rows: [row], mode: 'merge' })).error).toBeNull();
  expect(mocks.insert).toHaveBeenLastCalledWith([{ ...row, user_id: mocks.user, source_task_id: null }]);
  mocks.rows.tasks = [{ id: other }];
  await importBackupChunk({ section: 'day_tasks', table: 'day_tasks', rows: [row], mode: 'merge' });
  expect(mocks.insert).toHaveBeenLastCalledWith([{ ...row, user_id: mocks.user }]);
});
it('nulls a link whose task is already linked by another day task (unique link)', async () => {
  mocks.rows.tasks = [{ id: other }];
  mocks.rows.day_tasks = [{ id: other, source_task_id: other }];
  const row = { id, name: 'D', task_date: '2026-09-30', type: 'yes_no', source_task_id: other };
  await importBackupChunk({ section: 'day_tasks', table: 'day_tasks', rows: [row], mode: 'merge' });
  expect(mocks.insert).toHaveBeenLastCalledWith([{ ...row, user_id: mocks.user, source_task_id: null }]);
});
it('writes the default calendar last, after the rows its trigger could touch', async () => {
  const work = { id, name: 'Work', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false };
  const personal = { ...work, id: other, name: 'Personal', is_default: false };
  expect((await importBackupChunk({ section: 'planner', table: 'planner_calendars', rows: [work, personal], mode: 'replace', confirmation: 'planner' })).error).toBeNull();
  expect(mocks.upsert.mock.calls.at(-1)![0].map((row: { name: string }) => row.name)).toEqual(['Personal', 'Work']);
});
it('skips task_items whose task is absent and counts them', async () => {
  mocks.rows.tasks = [{ id: other }];
  const keep = { id, task_id: other, name: 'Step', is_done: false, position: 0 };
  const drop = { id: '00000000-0000-4000-8000-000000000004', task_id: '00000000-0000-4000-8000-000000000009', name: 'X', is_done: false, position: 1 };
  expect(await importBackupChunk({ section: 'backlog', table: 'task_items', rows: [keep, drop], mode: 'merge' })).toEqual({ imported: 1, skipped: 1, error: null });
  expect(mocks.insert).toHaveBeenCalledWith([{ ...keep, user_id: mocks.user }]);
});

it('exports habit carry-over fields and imports an old backup with them defaulted to false', async () => {
  mocks.rows.habits = [{ id, user_id: mocks.user, name: 'Gym', type: 'yes_no', schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true, allow_over_target: false }];
  mocks.rows.habit_completions = [{ id, habit_id: id, completed_date: '2026-09-28', completed: true, completed_late: true }];
  const built = parseBackup((await buildBackup({ sections: ['habits', 'habit_completions'], includePrivate: false })).data!);
  expect(built.sections.habits!.habits[0]).toMatchObject({ carry_over: true, allow_over_target: false });
  expect(built.sections.habit_completions!.habit_completions[0]).toMatchObject({ completed_late: true });
  const selects = mocks.from.mock.results.map((result) => result.value.select.mock.calls[0]?.[0]).filter(Boolean).join(' ');
  expect(selects).toContain('carry_over'); expect(selects).toContain('completed_late');

  mocks.rows = { habits: [{ id }] };
  const habitId = '00000000-0000-4000-8000-000000000003';
  const oldHabit = { id: habitId, name: 'Old', type: 'yes_no', schedule_type: 'daily', schedule_config: {} };
  expect((await importBackupChunk({ section: 'habits', table: 'habits', rows: [oldHabit], mode: 'merge' })).error).toBeNull();
  expect(mocks.insert).toHaveBeenLastCalledWith([{ ...oldHabit, user_id: mocks.user, carry_over: false }]);
  const oldCompletion = { id: habitId, habit_id: id, completed_date: '2026-09-30', completed: true };
  expect((await importBackupChunk({ section: 'habit_completions', table: 'habit_completions', rows: [oldCompletion], mode: 'replace', confirmation: 'habit_completions' })).error).toBeNull();
  expect(mocks.upsert).toHaveBeenLastCalledWith([{ ...oldCompletion, completed_late: false }], { onConflict: 'id' });
});

it('a Replace restore of an old habit leaves allow_over_target alone and applies the carry-over schedule rule', async () => {
  mocks.rows = { habits: [{ id, user_id: mocks.user, name: 'Live', type: 'count', schedule_type: 'daily', schedule_config: {}, allow_over_target: true }] };
  const oldHabit = { id, name: 'Old', type: 'count', schedule_type: 'daily', schedule_config: {} };
  expect((await importBackupChunk({ section: 'habits', table: 'habits', rows: [oldHabit], mode: 'replace', confirmation: 'habits' })).error).toBeNull();
  const sent = mocks.upsert.mock.calls.at(-1)![0][0];
  expect(sent).not.toHaveProperty('allow_over_target');
  expect(sent).toEqual({ ...oldHabit, user_id: mocks.user, carry_over: false });
  await importBackupChunk({ section: 'habits', table: 'habits', rows: [{ ...oldHabit, carry_over: true }], mode: 'replace', confirmation: 'habits' });
  expect(mocks.upsert.mock.calls.at(-1)![0][0]).toMatchObject({ carry_over: false });
  const specific = { ...oldHabit, schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true };
  await importBackupChunk({ section: 'habits', table: 'habits', rows: [specific], mode: 'replace', confirmation: 'habits' });
  expect(mocks.upsert.mock.calls.at(-1)![0][0]).toMatchObject({ carry_over: true });
});

it('refuses an unusable habit schedule before writing', async () => {
  const habit = { id, name: 'H', type: 'yes_no', schedule_type: 'specific_days', schedule_config: { days: 42 } };
  expect((await importBackupChunk({ section: 'habits', table: 'habits', rows: [habit], mode: 'merge' })).error).toContain('days');
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('reads only the rows a chunk touches, not the whole table', async () => {
  mocks.rows.habits = [{ id: other }];
  const row = { id, habit_id: other, completed_date: '2026-09-30', completed: true };
  expect((await importBackupChunk({ section: 'habit_completions', table: 'habit_completions', rows: [row], mode: 'merge' })).error).toBeNull();
  const reads = mocks.from.mock.calls.map(([table], index) => [table, mocks.from.mock.results[index].value.in.mock.calls]);
  expect(reads).toContainEqual(['habit_completions', [['id', [id]]]]);
  expect(reads).toContainEqual(['habits', [['id', [other]]]]);
  // The only query without an id filter is the insert itself.
  expect(reads.filter(([, calls]) => !(calls as unknown[]).length)).toEqual([['habit_completions', []]]);
});
