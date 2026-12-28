import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlannerAutoResolveMove, PlannerAutoResolveResult, PlannerAutoResolveStuck } from '@/actions/planner';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import { findPlannerConflicts } from '@/lib/planner/conflicts';
import type { PlannerBlock, PlannerEvent, PlannerOccurrence, PlannerWeekData } from '@/types/planner';
import type { Habit } from '@/types/database';

type Result = { data: unknown; error: string | null };
type AutoResult = { data: PlannerAutoResolveResult | null; error: string | null };
const actions = vi.hoisted(() => ({
  autoResolvePlannerConflicts: vi.fn<(...args: unknown[]) => Promise<AutoResult>>(),
  restorePlannerBlockException: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  setPlannerBlockException: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  createPlannerEvent: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  updatePlannerEvent: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  deletePlannerEvent: vi.fn<(...args: unknown[]) => Promise<Result>>(),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/planner',
  useSearchParams: () => new URLSearchParams('orientation=vertical&view=day'),
}));
vi.mock('@/actions/planner', () => ({
  autoResolvePlannerConflicts: actions.autoResolvePlannerConflicts,
  createPlannerBlock: vi.fn(), createPlannerCalendar: vi.fn(), createPlannerEvent: actions.createPlannerEvent,
  deletePlannerBlock: vi.fn(), deletePlannerCalendar: vi.fn(), deletePlannerEvent: actions.deletePlannerEvent,
  loadPlannerDayOccurrences: vi.fn(async () => ({ data: [], error: null })), restorePlannerBlockException: actions.restorePlannerBlockException,
  savePlannerDayLog: vi.fn(), setPlannerBlockException: actions.setPlannerBlockException, setPlannerCalendarVisibility: vi.fn(),
  startPlannerDayLog: vi.fn(), switchPlannerDayLogTemplate: vi.fn(), updatePlannerCalendar: vi.fn(),
  updatePlannerEvent: actions.updatePlannerEvent, updatePlannerBlock: vi.fn(),
}));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ setDayTaskCompleted: vi.fn(), updateDayTaskProgress: vi.fn(), completeDayTaskAtTime: vi.fn() }));

const MONDAY = '2026-08-24';
const SUNDAY = '2026-08-30';

const occurrence = (kind: PlannerOccurrence['kind'], sourceId: string, title: string, startTime: string, durationMinutes: number, dateKey = MONDAY): PlannerOccurrence => ({
  id: `${sourceId}:${dateKey}`, occurrenceKey: `${kind}:${sourceId}:${dateKey}`, kind, sourceId, title,
  dateKey, endDateKey: dateKey, isAllDay: false, startTime, durationMinutes, colorToken: 'blue', calendarId: null, reminderOffsets: [],
});
const flagged = (items: PlannerOccurrence[]) => {
  const conflicts = findPlannerConflicts(items);
  return items.map((item) => ({ ...item, hasConflict: conflicts.has(item.occurrenceKey), conflictsWith: conflicts.get(item.occurrenceKey) ?? [] }));
};
const block = (id: string, source: 'task' | 'habit', startTime: string): PlannerBlock => ({
  id, user_id: 'user', source_type: source, task_id: source === 'task' ? 't1' : null, habit_id: source === 'habit' ? 'h1' : null,
  start_date: MONDAY, start_time: startTime, duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '',
});
const habit: Habit = {
  id: 'h1', user_id: 'user', category_id: null, name: 'Read 30 min', description: null, type: 'yes_no', target_value: null, target_unit: null,
  schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '',
};
const teamSyncEvent: PlannerEvent = {
  id: 'ev', user_id: 'user', calendar_id: 'c1', title: 'Team sync', is_all_day: false, start_date: MONDAY, start_time: '08:00', duration_minutes: 120,
  all_day_duration_days: 1, location: null, notes: null, recurrence: null, recurrence_until: MONDAY, reminder_offsets: [], created_at: '', updated_at: '',
};
const teamSync = () => occurrence('event', 'ev', 'Team sync', '08:00', 120);
const read = (startTime = '09:00') => occurrence('habit', 'hb', 'Read 30 min', startTime, 30);
const meditate = (startTime = '09:30') => occurrence('habit', 'mb', 'Meditate', startTime, 30);
const base: PlannerWeekData = {
  startDateKey: MONDAY, endDateKey: SUNDAY, selectedDateKey: MONDAY, timeZone: 'UTC',
  calendars: [{ id: 'c1', user_id: 'user', name: 'Personal', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false, created_at: '', updated_at: '' }],
  externalConnections: [], externalCalendars: [], events: [teamSyncEvent], eventExceptions: [],
  blocks: [block('hb', 'habit', '09:00'), block('mb', 'habit', '09:30')], blockExceptions: [], occurrences: [],
  openTasks: [], dueHabits: [], blockHabits: [habit], noteReminders: [], journalExists: false, dayLog: null, dayLogTemplate: null, logTemplates: [],
  privateLogNotice: false, habitCompletions: {},
};
/** Before the pass: Read 30 min and Meditate sit under Team sync. After it: both moved out of the way. */
const before = (): PlannerWeekData => ({ ...base, occurrences: flagged([teamSync(), read(), meditate()]) });
const after = (): PlannerWeekData => ({ ...base, occurrences: flagged([teamSync(), read('10:00'), meditate('10:30')]) });

const moveOf = (item: PlannerOccurrence, to: string, extra: Partial<PlannerAutoResolveMove> = {}): PlannerAutoResolveMove => ({
  blockId: item.sourceId, originalDate: MONDAY, occurrenceKey: item.occurrenceKey, title: item.title, kind: 'habit',
  from: { dateKey: MONDAY, startTime: item.startTime! }, to: { dateKey: MONDAY, startTime: to }, because: ['Team sync'], previous: null, ...extra,
});
const stuckOf = (item: PlannerOccurrence): PlannerAutoResolveStuck => ({
  blockId: item.sourceId, originalDate: MONDAY, occurrenceKey: item.occurrenceKey, title: item.title, kind: 'habit',
  at: { dateKey: MONDAY, startTime: item.startTime! }, because: ['Team sync'],
});
const resolved = (result: Partial<PlannerAutoResolveResult> = {}, error: string | null = null): AutoResult => ({ data: { moved: [], couldNotMove: [], ...result }, error });

function renderPlanner(initialData = before(), autoResolve = true) {
  const view = render(<PlannerWorkspace initialData={initialData} reminderCues={[]} todayKey={MONDAY} initialOrientation="vertical" initialView="day" autoResolve={autoResolve} />);
  const rerender = (data: PlannerWeekData) => view.rerender(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey={MONDAY} initialOrientation="vertical" initialView="day" autoResolve={autoResolve} />);
  return { ...view, rerenderWith: rerender };
}
/** What an automatic move to `startTime` leaves stored on a day that had no exception. */
const movedTo = (startTime: string) => ({ isSkipped: false, movedDate: null, startTime, durationMinutes: null, keepInPlace: false });
const STALE = 'This block was changed since, so nothing was undone.';
const gridItem = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, ${MONDAY} at`) });
const movesNotice = () => screen.findByRole('region', { name: 'Automatic moves' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-24T07:50:00.000Z'));
  router.refresh.mockReset();
  actions.autoResolvePlannerConflicts.mockReset().mockResolvedValue(resolved());
  actions.restorePlannerBlockException.mockReset().mockResolvedValue({ data: null, error: null });
  actions.setPlannerBlockException.mockReset().mockResolvedValue({ data: {}, error: null });
  actions.createPlannerEvent.mockReset().mockResolvedValue({ data: {}, error: null });
  actions.updatePlannerEvent.mockReset().mockResolvedValue({ data: {}, error: null });
  actions.deletePlannerEvent.mockReset().mockResolvedValue({ data: null, error: null });
});
afterEach(() => vi.useRealTimers());

describe('auto-resolve trigger', () => {
  it('never runs while the setting is off', async () => {
    renderPlanner(before(), false);
    fireEvent.click(screen.getByRole('button', { name: /^Add event/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New event' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Standup' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(actions.createPlannerEvent).toHaveBeenCalled());
    expect(actions.autoResolvePlannerConflicts).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
  });

  it('runs once per load for the loaded week; refreshes, its own included, don’t run it again', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    const { rerenderWith } = renderPlanner();
    await movesNotice();
    expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(1);
    expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledWith(MONDAY, MONDAY);
    rerenderWith(after());
    rerenderWith({ ...after() });
    await Promise.resolve();
    expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(1);
    // Another week is another load.
    rerenderWith({ ...base, startDateKey: '2026-08-31', endDateKey: '2026-09-06', selectedDateKey: '2026-08-31', occurrences: [] });
    await waitFor(() => expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(2));
    expect(actions.autoResolvePlannerConflicts).toHaveBeenLastCalledWith('2026-08-31', '2026-08-31');
  });

  it('runs again after a Remy event is created or updated, but not after one is deleted', async () => {
    renderPlanner();
    await waitFor(() => expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^Add event/ }));
    let dialog = await screen.findByRole('dialog', { name: 'New event' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Standup' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(2));

    fireEvent.keyDown(gridItem('Team sync'), { key: 'Enter' });
    dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(actions.updatePlannerEvent).toHaveBeenCalled());
    await waitFor(() => expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(3));

    fireEvent.keyDown(gridItem('Team sync'), { key: 'Enter' });
    dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(actions.deletePlannerEvent).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(3);
  });

  it('reloads once when another writer got there first, without running again', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')], stoppedEarly: true }));
    renderPlanner();
    await movesNotice();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(1);
  });
});

describe('auto-resolve banner', () => {
  it('names one move and its cause, tags and outlines the block, and Undo pins it back in place', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    const { rerenderWith } = renderPlanner();
    const notice = await movesNotice();
    expect(notice).toHaveTextContent('Moved Read 30 min to 10:00 because of Team sync');
    expect(within(notice).queryByRole('button', { name: 'Undo all' })).toBeNull();
    rerenderWith(after());
    const card = gridItem('Read 30 min');
    expect(card).toHaveTextContent('Moved');
    expect(card).toHaveAccessibleName(/moved automatically/);
    expect(card).toHaveClass('is-moved');
    expect(gridItem('Meditate')).not.toHaveTextContent('Moved');

    fireEvent.click(within(notice).getByRole('button', { name: 'Undo moving Read 30 min' }));
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, null, { keepInPlace: true, expected: movedTo('10:00') }));
    expect(await screen.findByText('Move undone. Read 30 min is back at 09:00.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
    expect(gridItem('Read 30 min')).not.toHaveTextContent('Moved');
    // The line and its button are gone; focus goes to the toast.
    expect(screen.getByRole('button', { name: 'Dismiss' })).toHaveFocus();
  });

  it('lists several moves with an Undo each, and Undo all puts them all back pinned', async () => {
    const previous = { isSkipped: false, movedDate: null, startTime: '09:30:00', durationMinutes: null, keepInPlace: false };
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30', { previous })] }));
    renderPlanner();
    const notice = await movesNotice();
    const lines = within(notice).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual([
      'Moved Read 30 min to 10:00 because of Team syncUndo',
      'Moved Meditate to 10:30 because of Team syncUndo',
    ]);
    fireEvent.click(within(notice).getByRole('button', { name: 'Undo all' }));
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(2));
    expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, null, { keepInPlace: true, expected: movedTo('10:00') });
    expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('mb', MONDAY, previous, { keepInPlace: true, expected: { ...previous, startTime: '10:30' } });
    expect(await screen.findByText('Moves undone. Read 30 min and Meditate are back where they were.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
  });

  it('undoes one of several moves on its own', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30')] }));
    renderPlanner();
    const notice = await movesNotice();
    fireEvent.click(within(notice).getByRole('button', { name: 'Undo moving Meditate' }));
    await screen.findByText('Move undone. Meditate is back at 09:30.');
    expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(1);
    expect(notice).toHaveTextContent('Moved Read 30 min to 10:00');
    expect(notice).not.toHaveTextContent('Meditate');
  });

  it('says so when Undo fails and retries from the toast', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    actions.restorePlannerBlockException.mockResolvedValueOnce({ data: null, error: 'boom' });
    renderPlanner();
    const notice = await movesNotice();
    fireEvent.click(within(notice).getByRole('button', { name: 'Undo moving Read 30 min' }));
    expect(await screen.findByText('Couldn’t undo. Read 30 min stays at 10:00.')).toBeInTheDocument();
    expect(notice).toHaveTextContent('Moved Read 30 min to 10:00');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Move undone. Read 30 min is back at 09:00.')).toBeInTheDocument();
    expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(2);
    expect(actions.restorePlannerBlockException).toHaveBeenLastCalledWith('hb', MONDAY, null, { keepInPlace: true, expected: movedTo('10:00') });
  });

  it('flags a block it couldn’t move, and Fix opens that block’s editor with the manual panel', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ couldNotMove: [stuckOf(read())] }));
    renderPlanner();
    const notice = await screen.findByRole('region', { name: 'Couldn’t move automatically' });
    expect(notice).toHaveTextContent('Couldn’t move Read 30 min automatically: no free 30 min today. Left at 09:00.');
    fireEvent.click(within(notice).getByRole('button', { name: 'Fix Read 30 min' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    expect(within(dialog).getByRole('region', { name: 'Conflict' })).toBeInTheDocument();
  });

  it('reports a failed pass with what it couldn’t move, and Retry runs it again', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValueOnce({ data: null, error: 'Something went wrong.' });
    renderPlanner({ ...base, occurrences: flagged([teamSync(), read()]) });
    const notice = await screen.findByRole('region', { name: 'Automatic move failed' });
    expect(notice).toHaveTextContent('Couldn’t move Read 30 min. Nothing changed.');
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(actions.autoResolvePlannerConflicts).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Automatic move failed' })).toBeNull());
  });

  it('shows the moves a failed pass made before the failure, each undoable', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }, 'Something went wrong.'));
    renderPlanner();
    expect(await movesNotice()).toHaveTextContent('Moved Read 30 min to 10:00 because of Team sync');
    expect(screen.getByRole('region', { name: 'Automatic move failed' })).toHaveTextContent('Couldn’t move Meditate. Nothing else changed.');
  });

  it('is a polite live region and can be dismissed', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    renderPlanner();
    const notice = await movesNotice();
    expect(notice.parentElement).toHaveAttribute('aria-live', 'polite');
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss: Automatic moves' }));
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
  });

  it('drops a move’s Undo once the block day is changed again', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    const { rerenderWith } = renderPlanner();
    await movesNotice();
    rerenderWith(after());
    fireEvent.keyDown(gridItem('Read 30 min'), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '12:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull());
    expect(gridItem('Read 30 min')).not.toHaveTextContent('Moved');
  });
});

describe('Undo after the block changed again', () => {
  const failFor = (...blockIds: string[]) => actions.restorePlannerBlockException.mockImplementation(async (blockId) => ({ data: null, error: blockIds.includes(blockId as string) ? 'boom' : null }));
  const retime = async (title: string, startTime: string) => {
    fireEvent.keyDown(gridItem(title), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: startTime } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };

  it('withdraws the Retry of a failed Undo all when its block is retimed by hand', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30')] }));
    failFor('mb');
    renderPlanner();
    fireEvent.click(within(await movesNotice()).getByRole('button', { name: 'Undo all' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    await retime('Meditate', '12:00');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(2);
  });

  it('keeps retrying only the blocks that were not changed since', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30')] }));
    failFor('hb', 'mb');
    renderPlanner();
    fireEvent.click(within(await movesNotice()).getByRole('button', { name: 'Undo all' }));
    await screen.findByText(/^Couldn’t undo 2 moves\./);
    await retime('Meditate', '12:00');
    expect(screen.getByText('Couldn’t undo. Read 30 min stays at 10:00.')).toBeInTheDocument();
    actions.restorePlannerBlockException.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(1));
    expect(actions.restorePlannerBlockException.mock.calls[0][0]).toBe('hb');
  });

  it('says a block was changed elsewhere, offers no retry and loads the current state', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    actions.restorePlannerBlockException.mockResolvedValue({ data: null, error: STALE });
    renderPlanner();
    fireEvent.click(within(await movesNotice()).getByRole('button', { name: 'Undo moving Read 30 min' }));
    expect(await screen.findByText(STALE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
  });

  it('names the blocks Undo all left alone because they were changed elsewhere', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30')] }));
    actions.restorePlannerBlockException.mockImplementation(async (blockId) => ({ data: null, error: blockId === 'mb' ? STALE : null }));
    renderPlanner();
    fireEvent.click(within(await movesNotice()).getByRole('button', { name: 'Undo all' }));
    expect(await screen.findByText('Meditate was changed since, so that move was not undone.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('auto-resolve in the editors', () => {
  it('explains an automatic move in the block editor and moves it back with the pin', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    const { rerenderWith } = renderPlanner();
    await movesNotice();
    rerenderWith(after());
    fireEvent.keyDown(gridItem('Read 30 min'), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    const panel = within(dialog).getByRole('region', { name: 'Moved automatically' });
    expect(panel).toHaveTextContent('From 09:00 to 10:00 because of Team sync. Only today’s occurrence.');
    const back = within(panel).getByRole('button', { name: /^Move back to 09:00/ });
    expect(back).toHaveTextContent('Will clash with Team sync again');
    fireEvent.click(back);
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, null, { keepInPlace: true, expected: movedTo('10:00') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Move undone. Read 30 min is back at 09:00.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Automatic moves' })).toBeNull();
  });

  it('keeps the block editor open with an error when moving back fails', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00')] }));
    actions.restorePlannerBlockException.mockResolvedValueOnce({ data: null, error: 'boom' });
    const { rerenderWith } = renderPlanner();
    await movesNotice();
    rerenderWith(after());
    fireEvent.keyDown(gridItem('Read 30 min'), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Move back to 09:00/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t undo. Read 30 min stays at 10:00.');
  });

  it('tells the event editor what was moved off it', async () => {
    actions.autoResolvePlannerConflicts.mockResolvedValue(resolved({ moved: [moveOf(read(), '10:00'), moveOf(meditate(), '10:30')] }));
    const { rerenderWith } = renderPlanner();
    await movesNotice();
    rerenderWith(after());
    fireEvent.keyDown(gridItem('Team sync'), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    expect(dialog).toHaveTextContent('No conflicts. Read 30 min was moved to 10:00 and Meditate to 10:30.');
    expect(within(dialog).queryByRole('region', { name: 'Conflict' })).toBeNull();
  });
});
