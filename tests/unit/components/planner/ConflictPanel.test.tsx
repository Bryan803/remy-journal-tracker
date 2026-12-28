import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import { findPlannerConflicts } from '@/lib/planner/conflicts';
import type { PlannerWorkingHours } from '@/lib/planner/free-slots';
import type { PlannerBlock, PlannerBlockException, PlannerEvent, PlannerOccurrence, PlannerWeekData } from '@/types/planner';
import type { Habit } from '@/types/database';

type Result = { data: unknown; error: string | null };
const actions = vi.hoisted(() => ({
  setPlannerBlockException: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  restorePlannerBlockException: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  deletePlannerBlock: vi.fn<(...args: unknown[]) => Promise<Result>>(),
  loadPlannerDayOccurrences: vi.fn<(...args: unknown[]) => Promise<{ data: unknown[] | null; error: string | null }>>(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/planner',
  useSearchParams: () => new URLSearchParams('orientation=vertical&view=day'),
}));
vi.mock('@/actions/planner', () => ({
  createPlannerBlock: vi.fn(), createPlannerCalendar: vi.fn(), createPlannerEvent: vi.fn(),
  deletePlannerBlock: actions.deletePlannerBlock, deletePlannerCalendar: vi.fn(), deletePlannerEvent: vi.fn(),
  loadPlannerDayOccurrences: actions.loadPlannerDayOccurrences, restorePlannerBlockException: actions.restorePlannerBlockException,
  savePlannerDayLog: vi.fn(), setPlannerBlockException: actions.setPlannerBlockException, setPlannerCalendarVisibility: vi.fn(),
  startPlannerDayLog: vi.fn(), switchPlannerDayLogTemplate: vi.fn(), updatePlannerCalendar: vi.fn(),
  updatePlannerEvent: vi.fn(), updatePlannerBlock: vi.fn(),
}));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ setDayTaskCompleted: vi.fn(), updateDayTaskProgress: vi.fn(), completeDayTaskAtTime: vi.fn() }));

const MONDAY = '2026-08-24';
const SUNDAY = '2026-08-30';

const occurrence = (kind: PlannerOccurrence['kind'], sourceId: string, title: string, startTime: string, durationMinutes: number, dateKey = MONDAY, extra: Partial<PlannerOccurrence> = {}): PlannerOccurrence => ({
  id: `${sourceId}:${dateKey}`, occurrenceKey: kind === 'external' ? `external:${sourceId}` : `${kind}:${sourceId}:${dateKey}`, kind, sourceId, title,
  dateKey, endDateKey: dateKey, isAllDay: false, startTime, durationMinutes, colorToken: 'blue', calendarId: null, reminderOffsets: [], ...extra,
});
/** Flags conflicts the same way the week loader does. */
const flagged = (items: PlannerOccurrence[]) => {
  const conflicts = findPlannerConflicts(items);
  return items.map((item) => ({ ...item, hasConflict: conflicts.has(item.occurrenceKey), conflictsWith: conflicts.get(item.occurrenceKey) ?? [] }));
};
const block = (id: string, source: 'task' | 'habit', dateKey: string, startTime: string): PlannerBlock => ({
  id, user_id: 'user', source_type: source, task_id: source === 'task' ? 't1' : null, habit_id: source === 'habit' ? 'h1' : null,
  start_date: dateKey, start_time: startTime, duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '',
});
const habit: Habit = {
  id: 'h1', user_id: 'user', category_id: null, name: 'Read', description: null, type: 'yes_no', target_value: null, target_unit: null,
  schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '',
};
const teamSyncEvent: PlannerEvent = {
  id: 'ev', user_id: 'user', calendar_id: 'c1', title: 'Team sync', is_all_day: false, start_date: MONDAY, start_time: '08:00', duration_minutes: 120,
  all_day_duration_days: 1, location: null, notes: null, recurrence: null, recurrence_until: MONDAY, reminder_offsets: [], created_at: '', updated_at: '',
};
const base: PlannerWeekData = {
  startDateKey: MONDAY, endDateKey: SUNDAY, selectedDateKey: MONDAY, timeZone: 'UTC',
  calendars: [{ id: 'c1', user_id: 'user', name: 'Personal', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false, created_at: '', updated_at: '' }],
  externalConnections: [], externalCalendars: [], events: [teamSyncEvent], eventExceptions: [], blocks: [], blockExceptions: [], occurrences: [],
  openTasks: [], dueHabits: [], blockHabits: [habit], noteReminders: [], journalExists: false, dayLog: null, dayLogTemplate: null, logTemplates: [],
  privateLogNotice: false, habitCompletions: {},
};

const teamSync = (dateKey = MONDAY) => occurrence('event', 'ev', 'Team sync', '08:00', 120, dateKey);
const writeReport = (dateKey = MONDAY) => occurrence('task', 'tb', 'Write report', '09:00', 30, dateKey);
const read = (dateKey = MONDAY) => occurrence('habit', 'hb', 'Read', '09:00', 30, dateKey);

function renderPlanner(overrides: Partial<PlannerWeekData>, { todayKey = MONDAY, workingHours }: { todayKey?: string; workingHours?: PlannerWorkingHours } = {}) {
  const initialData = { ...base, selectedDateKey: todayKey, ...overrides, occurrences: flagged(overrides.occurrences ?? []) };
  return render(<PlannerWorkspace initialData={initialData} reminderCues={[]} todayKey={todayKey} initialOrientation="vertical" initialView="day" workingHours={workingHours} />);
}
const gridItem = (title: string, dateKey = MONDAY) => screen.getByRole('button', { name: new RegExp(`^${title}, ${dateKey} at`) });
const open = async (title: string, dialogName: string, dateKey = MONDAY) => {
  fireEvent.keyDown(gridItem(title, dateKey), { key: 'Enter' });
  return screen.findByRole('dialog', { name: dialogName });
};
/** The stored state a move or skip left, which Undo sends along. */
const left = (state: object) => ({ expected: { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null, keepInPlace: false, ...state } });
const conflictPanel = (dialog: HTMLElement) => within(dialog).getByRole('region', { name: 'Conflict' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-24T07:50:00.000Z'));
  actions.setPlannerBlockException.mockReset().mockImplementation(async (_blockId, _date, input) => {
    const { skipped = false, movedDate = null, startTime = null, durationMinutes = null } = input as { skipped?: boolean; movedDate?: string | null; startTime?: string | null; durationMinutes?: number | null };
    return { data: { is_skipped: skipped, moved_date: movedDate, start_time: startTime, duration_minutes: durationMinutes, keep_in_place: false }, error: null };
  });
  actions.restorePlannerBlockException.mockReset().mockResolvedValue({ data: null, error: null });
  actions.deletePlannerBlock.mockReset().mockResolvedValue({ data: null, error: null });
  actions.loadPlannerDayOccurrences.mockReset().mockResolvedValue({ data: [], error: null });
});
afterEach(() => vi.useRealTimers());

describe('conflict panel: task block', () => {
  const taskDay = (extra: PlannerOccurrence[] = []) => ({ blocks: [block('tb', 'task', MONDAY, '09:00')], occurrences: [teamSync(), writeReport(), ...extra] });

  it('names the clash and offers the next free slot, tomorrow and the tray, with times in the button names', async () => {
    renderPlanner(taskDay());
    const panel = conflictPanel(await open('Write report', 'Edit work session'));
    expect(panel).toHaveTextContent('Clashes with');
    expect(panel).toHaveTextContent('Team sync · 08:00–10:00 · Event');
    const buttons = within(panel).getAllByRole('button').map((button) => button.textContent);
    expect(buttons[0]).toMatch(/^Move to 10:00Today · next free 30 min · within 07:00–22:00/);
    expect(buttons[1]).toMatch(/^Move to tomorrow 09:00/);
    expect(buttons[2]).toMatch(/^Back to tray/);
    expect(panel).not.toHaveTextContent('Only this day is moved');
    expect(actions.loadPlannerDayOccurrences).not.toHaveBeenCalled();
  });

  it('moves only this occurrence, closes the editor, outlines the block and offers Undo that removes the exception', async () => {
    renderPlanner(taskDay());
    const dialog = await open('Write report', 'Edit work session');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Move to 10:00/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(actions.setPlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, { movedDate: null, startTime: '10:00', durationMinutes: null });
    expect(screen.getByText('Moved Write report to 10:00')).toBeInTheDocument();
    expect(gridItem('Write report')).toHaveClass('is-moved');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Move undone. Write report is back at 09:00.')).toBeInTheDocument();
    expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, null, left({ startTime: '10:00' }));
  });

  it('restores a previous exception exactly on Undo and keeps its length when moving', async () => {
    const previous: PlannerBlockException = { id: 'x1', user_id: 'user', block_id: 'tb', original_date: MONDAY, is_skipped: false, moved_date: null, start_time: '09:00:00', duration_minutes: 30, keep_in_place: false, created_at: '', updated_at: '' };
    renderPlanner({ ...taskDay(), blockExceptions: [previous] });
    const dialog = await open('Write report', 'Edit work session');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Move to 10:00/ }));
    await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, { movedDate: null, startTime: '10:00', durationMinutes: 30 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, { isSkipped: false, movedDate: null, startTime: '09:00:00', durationMinutes: 30, keepInPlace: false }, left({ startTime: '10:00', durationMinutes: 30 })));
  });

  it('keeps the pin in the Undo snapshot, so a pin-only day is restored as pinned', async () => {
    const pinOnly: PlannerBlockException = { id: 'x2', user_id: 'user', block_id: 'tb', original_date: MONDAY, is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true, created_at: '', updated_at: '' };
    renderPlanner({ ...taskDay(), blockExceptions: [pinOnly] });
    fireEvent.click(within(await open('Write report', 'Edit work session')).getByRole('button', { name: /^Move to 10:00/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null, keepInPlace: true }, left({ startTime: '10:00' })));
  });

  it('moves focus to the toast’s Undo once the editor closes after a move', async () => {
    renderPlanner(taskDay());
    fireEvent.click(within(await open('Write report', 'Edit work session')).getByRole('button', { name: /^Move to 10:00/ }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    await waitFor(() => expect(undo).toHaveFocus());
  });

  it('replays the outline when Undo puts the block back on the same day', async () => {
    renderPlanner(taskDay());
    fireEvent.click(within(await open('Write report', 'Edit work session')).getByRole('button', { name: /^Move to 10:00/ }));
    await waitFor(() => expect(gridItem('Write report')).toHaveClass('is-moved'));
    const first = gridItem('Write report').getAttribute('data-replay');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Move undone. Write report is back at 09:00.');
    expect(gridItem('Write report')).toHaveClass('is-moved');
    expect(gridItem('Write report').getAttribute('data-replay')).not.toBe(first);
  });

  it('withdraws the toast’s Undo when the same block day is changed again, so Undo can’t revert the later change', async () => {
    renderPlanner({ blocks: [block('hb', 'habit', MONDAY, '09:00')], occurrences: [teamSync(), read()] });
    fireEvent.click(within(await open('Read', 'Edit habit block')).getByRole('button', { name: /^Move to 10:00/ }));
    expect(await screen.findByText('Moved Read to 10:00')).toBeInTheDocument();
    const dialog = await open('Read', 'Edit habit block');
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '11:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenLastCalledWith('hb', MONDAY, expect.objectContaining({ startTime: '11:00' })));
    await waitFor(() => expect(screen.queryByText('Moved Read to 10:00')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('titles the panel with a heading', async () => {
    renderPlanner(taskDay());
    const panel = conflictPanel(await open('Write report', 'Edit work session'));
    expect(within(panel).getByRole('heading', { level: 3, name: 'Clashes with' })).toBeInTheDocument();
  });

  it('offers slots from the current time while the panel stays open', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-08-24T07:50:00.000Z'));
    renderPlanner(taskDay(), { workingHours: { start: '07:00', end: '22:00' } });
    const panel = conflictPanel(await open('Write report', 'Edit work session'));
    expect(within(panel).getByRole('button', { name: /^Move to 10:00/ })).toBeInTheDocument();
    // Two hours later the 10:00 slot is in the past; the next free 30 min starts now.
    act(() => { vi.setSystemTime(new Date('2026-08-24T10:20:00.000Z')); vi.advanceTimersByTime(60_000); });
    expect(within(panel).getByRole('button', { name: /^Move to 10:2/ })).toBeInTheDocument();
  });

  it('says so when Undo fails and lets the user retry from the same button', async () => {
    actions.restorePlannerBlockException.mockResolvedValueOnce({ data: null, error: 'boom' });
    renderPlanner(taskDay());
    fireEvent.click(within(await open('Write report', 'Edit work session')).getByRole('button', { name: /^Move to 10:00/ }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(undo);
    expect(await screen.findByText('Couldn’t undo. Write report stays at 10:00.')).toBeInTheDocument();
    expect(undo).toHaveTextContent('Retry');
    fireEvent.click(undo);
    expect(await screen.findByText('Move undone. Write report is back at 09:00.')).toBeInTheDocument();
    expect(actions.restorePlannerBlockException).toHaveBeenCalledTimes(2);
  });

  it('makes tomorrow the primary move when today has no free slot', async () => {
    renderPlanner(taskDay(), { workingHours: { start: '07:00', end: '10:00' } });
    const panel = conflictPanel(await open('Write report', 'Edit work session'));
    expect(panel).toHaveTextContent('No free time left today. Looked for 30 min within 07:00–10:00, from now.');
    const [first, second] = within(panel).getAllByRole('button');
    expect(first).toHaveAccessibleName(/^Move to tomorrow 09:00/);
    expect(second).toHaveAccessibleName(/^Move to next free slot/);
    expect(second).toBeDisabled();
    fireEvent.click(first);
    await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenCalledWith('tb', MONDAY, { movedDate: '2026-08-25', startTime: '09:00', durationMinutes: null }));
    expect(await screen.findByText('Moved Write report to tomorrow 09:00')).toBeInTheDocument();
  });

  it('leaves only Back to tray when neither today nor tomorrow has room', async () => {
    const tuesdayBusy = occurrence('event', 'ev2', 'Offsite', '07:00', 180, '2026-08-25');
    renderPlanner(taskDay([tuesdayBusy]), { workingHours: { start: '07:00', end: '10:00' } });
    const panel = conflictPanel(await open('Write report', 'Edit work session'));
    expect(panel).toHaveTextContent('No free time left today or tomorrow.');
    expect(within(panel).getByRole('button', { name: /^Move to tomorrow/ })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: /^Move to tomorrow/ })).toHaveTextContent('No free 30 min tomorrow either');
    const tray = within(panel).getByRole('button', { name: /^Back to tray/ });
    expect(tray).toBeEnabled();
    fireEvent.click(tray);
    await waitFor(() => expect(actions.deletePlannerBlock).toHaveBeenCalledWith('tb'));
    expect(await screen.findByText('Write report is back in the tray.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('shows an inline error and changes nothing when a move fails, and retries on Try again', async () => {
    actions.setPlannerBlockException.mockResolvedValueOnce({ data: null, error: 'boom' });
    renderPlanner(taskDay());
    const dialog = await open('Write report', 'Edit work session');
    const move = within(dialog).getByRole('button', { name: /^Move to 10:00/ });
    fireEvent.click(move);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t move Write report. Nothing changed.');
    expect(screen.getByRole('dialog', { name: 'Edit work session' })).toBeInTheDocument();
    expect(screen.queryByText(/^Moved /)).toBeNull();
    expect(gridItem('Write report')).not.toHaveClass('is-moved');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(actions.setPlannerBlockException).toHaveBeenCalledTimes(2);
  });

  it('marks the pressed button as moving and holds the other actions while the move runs', async () => {
    let finish: (value: Result) => void = () => {};
    actions.setPlannerBlockException.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    renderPlanner(taskDay());
    const dialog = await open('Write report', 'Edit work session');
    const move = within(dialog).getByRole('button', { name: /^Move to 10:00/ });
    fireEvent.click(move);
    expect(move).toHaveAttribute('aria-busy', 'true');
    expect(move).toHaveTextContent('Moving…');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Back to tray/ }));
    expect(actions.deletePlannerBlock).not.toHaveBeenCalled();
    await act(async () => finish({ data: {}, error: null }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('swaps the panel for the live notice once the draft time changes', async () => {
    renderPlanner(taskDay());
    const dialog = await open('Write report', 'Edit work session');
    expect(conflictPanel(dialog)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '08:30' } });
    expect(within(dialog).queryByRole('region', { name: 'Conflict' })).toBeNull();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Clashes with Team sync. You can still save.');
  });
});

describe('conflict panel: task block on the last loaded day', () => {
  const sundayDay = () => ({ selectedDateKey: SUNDAY, blocks: [block('tb', 'task', SUNDAY, '09:00')], occurrences: [teamSync(SUNDAY), writeReport(SUNDAY)] });
  beforeEach(() => vi.setSystemTime(new Date('2026-08-30T07:50:00.000Z')));

  it('loads the next Monday before offering tomorrow, so the time accounts for its plans', async () => {
    let resolve: (value: { data: unknown[]; error: null }) => void = () => {};
    actions.loadPlannerDayOccurrences.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    renderPlanner(sundayDay(), { todayKey: SUNDAY });
    const panel = conflictPanel(await open('Write report', 'Edit work session', SUNDAY));
    expect(actions.loadPlannerDayOccurrences).toHaveBeenCalledWith('2026-08-31');
    const pending = within(panel).getByRole('button', { name: /^Move to tomorrow/ });
    expect(pending).toBeDisabled();
    expect(pending).toHaveTextContent('Finding the next free 30 min…');
    // Monday 09:00 is taken, so the same clock time is not offered; the earliest free time is.
    await act(async () => resolve({ data: [occurrence('event', 'mon', 'Planning', '09:00', 60, '2026-08-31')], error: null }));
    expect(within(panel).getByRole('button', { name: /^Move to tomorrow 07:00/ })).toBeEnabled();
    expect(within(panel).queryByRole('button', { name: /^Move to tomorrow 09:00/ })).toBeNull();
  });

  it('offers to check again when the next day cannot be loaded', async () => {
    actions.loadPlannerDayOccurrences.mockResolvedValueOnce({ data: null, error: 'offline' });
    renderPlanner(sundayDay(), { todayKey: SUNDAY });
    const panel = conflictPanel(await open('Write report', 'Edit work session', SUNDAY));
    const retry = await within(panel).findByRole('button', { name: /^Check tomorrow again/ });
    fireEvent.click(retry);
    expect(await within(panel).findByRole('button', { name: /^Move to tomorrow 09:00/ })).toBeEnabled();
    expect(actions.loadPlannerDayOccurrences).toHaveBeenCalledTimes(2);
  });
});

describe('conflict panel: habit block', () => {
  const habitDay = () => ({ blocks: [block('hb', 'habit', MONDAY, '09:00')], occurrences: [teamSync(), read()] });

  it('offers the next free slot and skipping this day, never another day, and says only this day moves', async () => {
    renderPlanner(habitDay());
    const panel = conflictPanel(await open('Read', 'Edit habit block'));
    expect(within(panel).getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^Move to 10:00/),
      expect.stringMatching(/^Skip today on Planner/),
    ]);
    expect(within(panel).queryByRole('button', { name: /tomorrow|tray/i })).toBeNull();
    expect(panel).toHaveTextContent('Only this day is moved. Other days stay put.');
    expect(actions.loadPlannerDayOccurrences).not.toHaveBeenCalled();
  });

  it('skips this day on the Planner with Undo', async () => {
    renderPlanner(habitDay());
    fireEvent.click(within(await open('Read', 'Edit habit block')).getByRole('button', { name: /^Skip today on Planner/ }));
    await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, { skipped: true }));
    expect(await screen.findByText('Skipped Read today on Planner')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Skip undone. Read is back at 09:00.')).toBeInTheDocument();
    expect(actions.restorePlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, null, left({ isSkipped: true }));
  });

  it('notes that no free time is left today and keeps only the skip', async () => {
    renderPlanner(habitDay(), { workingHours: { start: '07:00', end: '10:00' } });
    const panel = conflictPanel(await open('Read', 'Edit habit block'));
    expect(panel).toHaveTextContent('No free time left today.');
    expect(within(panel).getAllByRole('button').map((button) => button.textContent)).toEqual([expect.stringMatching(/^Skip today on Planner/)]);
  });
});

describe('conflict panel: events', () => {
  it('lists the blocks in a Remy event’s way, each with its own move, and never moves the event', async () => {
    const both = [teamSync(), read(), occurrence('task', 'tb', 'Write report', '09:15', 30)];
    renderPlanner({ blocks: [block('hb', 'habit', MONDAY, '09:00'), block('tb', 'task', MONDAY, '09:15')], occurrences: both });
    const dialog = await open('Team sync', 'Edit event');
    const panel = conflictPanel(dialog);
    expect(panel).toHaveTextContent('Team sync is an event, so it stays where it is. You can move what’s in its way.');
    expect(within(panel).getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^Move Read to 10:00Today · next free 30 min/),
      expect.stringMatching(/^Move Write report to 10:00/),
    ]);
    fireEvent.change(within(dialog).getByLabelText('Location'), { target: { value: 'Room 4' } });
    fireEvent.click(within(panel).getByRole('button', { name: /^Move Read to 10:00/ }));
    await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenCalledWith('hb', MONDAY, { movedDate: null, startTime: '10:00', durationMinutes: null }));
    expect(await screen.findByText('Moved Read to 10:00')).toBeInTheDocument();
    // The event editor stays open with its unsaved edits.
    expect(screen.getByRole('dialog', { name: 'Edit event' })).toBe(dialog);
    expect(within(dialog).getByLabelText('Location')).toHaveValue('Room 4');
  });

  it('opens a clashing Outlook event as a read-only sheet that can move the blocks in its way', async () => {
    const outlook = occurrence('external', 'ext1', 'Design review', '08:30', 60, MONDAY, { provider: 'microsoft', providerLabel: 'Microsoft Outlook', isReadOnly: true, href: 'https://outlook.example/e/1' });
    renderPlanner({ events: [], blocks: [block('tb', 'task', MONDAY, '09:00')], occurrences: [outlook, writeReport()] });
    const dialog = await open('Design review', 'Outlook event');
    expect(dialog).toHaveTextContent('Read-only · Microsoft Outlook');
    const panel = conflictPanel(dialog);
    expect(panel).toHaveTextContent('Outlook events can’t be moved here. Move your own items instead.');
    expect(within(panel).getByRole('button', { name: /^Move Write report to 07:50/ })).toBeEnabled();
    expect(within(dialog).getByRole('link', { name: 'Open in Outlook' })).toHaveAttribute('href', 'https://outlook.example/e/1');
  });

  it('still opens a clash-free external event at its provider', () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const outlook = occurrence('external', 'ext1', 'Design review', '13:00', 60, MONDAY, { provider: 'microsoft', isReadOnly: true, href: 'https://outlook.example/e/1' });
    renderPlanner({ events: [], blocks: [block('tb', 'task', MONDAY, '09:00')], occurrences: [outlook, writeReport()] });
    fireEvent.keyDown(gridItem('Design review'), { key: 'Enter' });
    expect(opened).toHaveBeenCalledWith('https://outlook.example/e/1', '_blank', 'noopener,noreferrer');
    expect(screen.queryByRole('dialog')).toBeNull();
    opened.mockRestore();
  });
});
