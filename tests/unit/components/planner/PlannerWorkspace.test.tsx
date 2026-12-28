import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import type { PlannerCalendar, PlannerEvent, PlannerOccurrence, PlannerWeekData } from '@/types/planner';
import type { DayTask, Habit } from '@/types/database';
import { daysLate } from '@/lib/lateness';

const actions = vi.hoisted(() => ({
  updatePlannerBlock: vi.fn(async () => ({ data: null, error: null })),
  createPlannerBlock: vi.fn(async () => ({ data: null, error: null })),
  createPlannerEvent: vi.fn(async () => ({ data: null, error: null })),
}));
const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
  usePathname: () => '/planner',
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/actions/planner', () => ({
  createPlannerBlock: actions.createPlannerBlock, createPlannerCalendar: vi.fn(), createPlannerEvent: actions.createPlannerEvent,
  deletePlannerBlock: vi.fn(), deletePlannerCalendar: vi.fn(), deletePlannerEvent: vi.fn(),
  loadPlannerDayOccurrences: vi.fn(), restorePlannerBlockException: vi.fn(), savePlannerDayLog: vi.fn(), setPlannerBlockException: vi.fn(), setPlannerCalendarVisibility: vi.fn(),
  startPlannerDayLog: vi.fn(), switchPlannerDayLogTemplate: vi.fn(), updatePlannerCalendar: vi.fn(),
  updatePlannerEvent: vi.fn(), updatePlannerBlock: actions.updatePlannerBlock,
}));
const completions = vi.hoisted(() => ({ recordCompletion: vi.fn(async () => ({ data: {}, error: null })) }));
vi.mock('@/lib/habits/completions', () => completions);
const dayTasks = vi.hoisted(() => ({
  setDayTaskCompleted: vi.fn(async () => ({ data: { completed_at: '2026-08-26T10:00:00Z' }, error: null })),
  updateDayTaskProgress: vi.fn(), completeDayTaskAtTime: vi.fn(),
}));
vi.mock('@/actions/day-tasks', () => dayTasks);

const task = (id: string): DayTask => ({
  id, user_id: 'user', name: `Task ${id}`, task_date: '2026-08-24', type: 'yes_no',
  target_value: null, target_unit: null, current_value: null, completed_time: null,
  submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '',
});
const habit = (id: string): Habit => ({
  id, user_id: 'user', category_id: null, name: `Habit ${id}`, description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '',
});

const data: PlannerWeekData = {
  startDateKey: '2026-08-24', endDateKey: '2026-08-30', selectedDateKey: '2026-08-24', timeZone: 'UTC',
  calendars: [], externalConnections: [], externalCalendars: [], events: [], eventExceptions: [],
  blocks: [], blockExceptions: [], occurrences: [],
  openTasks: [task('a'), task('b')], dueHabits: [habit('x'), habit('y')], blockHabits: [], noteReminders: [],
  journalExists: false, dayLog: null, dayLogTemplate: null, logTemplates: [], privateLogNotice: false, habitCompletions: {},
};

describe('PlannerWorkspace rail', () => {
  it('replaces a block editor when an event is opened', async () => {
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Schedule' })[0]);
    expect(await screen.findByRole('dialog', { name: 'Schedule work session' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Add event')[0].closest('button')!);
    expect(screen.getAllByRole('dialog', { hidden: true })).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Schedule work session' })).not.toBeInTheDocument();
  });

  it.each([false, true])('Undo sends the actual previous one-off placement (pinned %s)', async (pinned) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-24T06:00:00Z'));
    onTestFinished(() => { vi.useRealTimers(); });
    const api = await import('@/actions/planner');
    vi.mocked(api.setPlannerBlockException).mockResolvedValue({ data: null, error: null });
    vi.mocked(api.restorePlannerBlockException).mockResolvedValue({ data: null, error: null });
    const occurrence: PlannerOccurrence = { id: 'blk:2026-08-25', occurrenceKey: 'habit:blk:2026-08-25', conflictsWith: ['event:event:2026-08-25'], kind: 'habit', sourceId: 'blk', title: 'Read', dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false, startTime: '09:00', durationMinutes: 30, colorToken: 'forest', calendarId: null, reminderOffsets: [] };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-25', start_time: '09:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: true, created_at: '', updated_at: '' };
    const pin = { id: 'pin', user_id: 'user', block_id: 'blk', original_date: '2026-08-25', is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true, created_at: '', updated_at: '' };
    render(<PlannerWorkspace initialData={{ ...data, selectedDateKey: '2026-08-25', blocks: [block], blockHabits: [habit('h1')], blockExceptions: pinned ? [pin] : [], occurrences: [occurrence, { ...occurrence, id: 'event', sourceId: 'event', occurrenceKey: 'event:event:2026-08-25', kind: 'event', title: 'Meeting' }] }} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Read, 2026-08-25 at/ }), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Move to 07:00/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.restorePlannerBlockException).toHaveBeenCalledWith('blk', '2026-08-25', expect.objectContaining({ movedDate: '2026-08-25', startTime: '09:00', durationMinutes: 30 }), expect.objectContaining({ expected: expect.objectContaining({ movedDate: '2026-08-25', startTime: '07:00', durationMinutes: 30 }) })));
  });
  it('renders the task tray and due-habit lists inside scroll containers', () => {
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    // The desktop rail schedule buttons come from the task tray; the plan buttons from the habit tray.
    const scheduleButton = screen.getAllByRole('button', { name: 'Schedule' })[0];
    const planButton = screen.getAllByRole('button', { name: 'Plan' })[0];
    expect(scheduleButton.closest('.overflow-y-auto')).not.toBeNull();
    expect(planButton.closest('.overflow-y-auto')).not.toBeNull();
  });

  it('offers a Day/Week range toggle and steps a single day when in day view', () => {
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    // The Day/Week toggle exists and marks the active view.
    expect(screen.getByRole('button', { name: 'day' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'week' })).toHaveAttribute('aria-pressed', 'false');
    // Previous/Next step by one day in day view.
    navigation.push.mockClear();
    screen.getByRole('button', { name: 'Next day' }).click();
    expect(navigation.push).toHaveBeenCalledWith(expect.stringContaining('date=2026-08-25'), expect.anything());
    expect(navigation.push).toHaveBeenCalledWith(expect.stringContaining('view=day'), expect.anything());
  });

  it('steps a whole week when in week view', () => {
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    navigation.push.mockClear();
    screen.getByRole('button', { name: 'Next week' }).click();
    // The loaded week starts 2026-08-24, so next week jumps to 2026-08-31.
    expect(navigation.push).toHaveBeenCalledWith(expect.stringContaining('date=2026-08-31'), expect.anything());
  });

  it('completes a yes/no habit from its block editor, not from the timeline block', async () => {
    const yesNoHabit = habit('h1');
    const blockOccurrence = (dateKey: string): PlannerOccurrence => ({
      id: `blk:${dateKey}`, occurrenceKey: `habit:blk:${dateKey}`, kind: 'habit', sourceId: 'blk', title: 'Clock-In Kerja',
      dateKey, endDateKey: dateKey, isAllDay: false, startTime: '08:00', durationMinutes: 30, colorToken: 'forest',
      calendarId: null, reminderOffsets: [],
    });
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-24', start_time: '08:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const withBlock = { ...data, blocks: [block], blockHabits: [yesNoHabit], occurrences: [blockOccurrence('2026-08-24')] };
    completions.recordCompletion.mockClear();
    navigation.refresh.mockClear();
    render(<PlannerWorkspace initialData={withBlock} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: /^Clock-In Kerja, 2026-08-24 at/ }), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    const markDone = screen.getByRole('button', { name: 'Mark done' });
    expect(dialog).toContainElement(markDone);
    expect(markDone).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(markDone);
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', dateKey: '2026-08-24', completed: true }));
    // Same path as before: the save refreshes the page data so Home, Habits and the grid follow.
    await vi.waitFor(() => expect(navigation.refresh).toHaveBeenCalled());
    expect(screen.getByRole('dialog', { name: 'Edit habit block' })).toBeInTheDocument();
  });

  it('keeps a future-dated habit block read-only in its editor', async () => {
    const yesNoHabit = habit('h1');
    const blockOccurrence: PlannerOccurrence = {
      id: 'blk:f', occurrenceKey: 'habit:blk:2026-08-30', kind: 'habit', sourceId: 'blk', title: 'Clock-In Kerja',
      dateKey: '2026-08-30', endDateKey: '2026-08-30', isAllDay: false, startTime: '08:00', durationMinutes: 30, colorToken: 'forest',
      calendarId: null, reminderOffsets: [],
    };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-30', start_time: '08:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const future = { ...data, selectedDateKey: '2026-08-30', blocks: [block], blockHabits: [yesNoHabit], occurrences: [blockOccurrence] };
    render(<PlannerWorkspace initialData={future} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Clock-In Kerja, 2026-08-30 at/ }), { key: 'Enter' });
    await screen.findByRole('dialog', { name: 'Edit habit block' });
    expect(screen.getByText('Future days can’t be marked done yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull();
  });

  it('opens a planned habit block in the full editor and saves reminders for all future times', async () => {
    const occurrence: PlannerOccurrence = {
      id: 'blk:2026-08-24', occurrenceKey: 'habit:blk:2026-08-24', kind: 'habit', sourceId: 'blk', title: 'Read',
      dateKey: '2026-08-24', endDateKey: '2026-08-24', isAllDay: false, startTime: '21:00', durationMinutes: 20, colorToken: 'blue',
      calendarId: null, reminderOffsets: [10],
    };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-01', start_time: '21:00', duration_minutes: 20, reminder_offsets: [10], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    const withBlock = { ...data, blocks: [block], blockHabits: [habit('h1')], occurrences: [occurrence] };
    render(<PlannerWorkspace initialData={withBlock} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Read, 2026-08-24 at 21:00/ }), { key: 'Enter' });
    const dialog = await screen.findByRole('dialog', { name: 'Edit habit block' });
    // Enter on a block must not also open the timeline's "New event" form underneath.
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    // Reminders are shown prefilled but locked while "This time only" is selected.
    expect(screen.getByRole('checkbox', { name: '10 min' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '10 min' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'At start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('blk', expect.objectContaining({
      sourceType: 'habit', sourceId: 'h1', startDate: '2026-08-01', startTime: '21:00', durationMinutes: 20, reminderOffsets: [10, 0],
    })));
    expect(dialog).toBeInTheDocument();
  });

  const editHabitBlock = async (offsets: number[]) => {
    const occurrence: PlannerOccurrence = {
      id: 'blk:2026-08-24', occurrenceKey: 'habit:blk:2026-08-24', kind: 'habit', sourceId: 'blk', title: 'Read',
      dateKey: '2026-08-24', endDateKey: '2026-08-24', isAllDay: false, startTime: '21:00', durationMinutes: 20, colorToken: 'blue',
      calendarId: null, reminderOffsets: offsets,
    };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-01', start_time: '21:00', duration_minutes: 20, reminder_offsets: offsets, quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
    render(<PlannerWorkspace initialData={{ ...data, blocks: [block], blockHabits: [habit('h1')], occurrences: [occurrence] }} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Read, 2026-08-24 at 21:00/ }), { key: 'Enter' });
    await screen.findByRole('dialog', { name: 'Edit habit block' });
    fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
  };

  it('saves -30 when "30 min after" checked', async () => {
    actions.createPlannerBlock.mockClear();
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Schedule' })[0]);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('checkbox', { name: '30 min after' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to planner' }));
    await vi.waitFor(() => expect(actions.createPlannerBlock).toHaveBeenCalledWith(expect.objectContaining({ reminderOffsets: expect.arrayContaining([-30]) })));
  });

  it('editing block with existing [-15, 10] keeps both checked and saved', async () => {
    actions.updatePlannerBlock.mockClear();
    await editHabitBlock([-15, 10]);
    expect(screen.getByRole('checkbox', { name: '15 min after' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '10 min' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('blk', expect.objectContaining({ reminderOffsets: [-15, 10] })));
  });

  it('preserves an existing offset that has no chip', async () => {
    actions.updatePlannerBlock.mockClear();
    await editHabitBlock([45]);
    fireEvent.click(screen.getByRole('checkbox', { name: '30 min after' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('blk', expect.objectContaining({ reminderOffsets: [45, -30] })));
  });

  it('event editor offers the after-start choices', async () => {
    actions.createPlannerEvent.mockClear();
    render(<PlannerWorkspace initialData={data} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    fireEvent.click(screen.getAllByRole('button', { name: /Add event/ })[0]);
    await screen.findByRole('dialog', { name: 'New event' });
    fireEvent.click(screen.getByRole('checkbox', { name: '15 min after' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await vi.waitFor(() => expect(actions.createPlannerEvent).toHaveBeenCalledWith(expect.objectContaining({ reminderOffsets: [-15] })));
  });

  it('disables unchecked chips at 8 selected', async () => {
    await editHabitBlock([0, 10, 30, 60, 1440, -5, -15, -30]);
    expect(screen.getByText('Up to 8 reminders.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '1 hour after' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: '10 min' })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: '10 min' }));
    expect(screen.getByRole('checkbox', { name: '1 hour after' })).toBeEnabled();
    expect(screen.queryByText('Up to 8 reminders.')).toBeNull();
  });

  it('shows a legacy 45 offset as a removable chip', async () => {
    actions.updatePlannerBlock.mockClear();
    await editHabitBlock([45, 120, -90]);
    expect(screen.getByRole('button', { name: 'Remove 45 min before' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove 2 h before' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove 90 min after' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove 45 min before' }));
    expect(screen.queryByRole('button', { name: 'Remove 45 min before' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('blk', expect.objectContaining({ reminderOffsets: [120, -90] })));
  });

  it('groups are labelled', async () => {
    await editHabitBlock([]);
    expect(screen.getByRole('group', { name: 'Before' })).toContainElement(screen.getByRole('checkbox', { name: '10 min' }));
    expect(screen.getByRole('group', { name: 'After start' })).toContainElement(screen.getByRole('checkbox', { name: '15 min after' }));
  });
});

it('reloads the Planner once the profile’s day is over, and today’s column follows', () => {
  vi.useFakeTimers();
  // 23:59 on 24 August in Jakarta (UTC+7).
  vi.setSystemTime(new Date('2026-08-24T16:59:00.000Z'));
  onTestFinished(() => { vi.useRealTimers(); });
  navigation.refresh.mockClear();
  const planner = (todayKey: string) => <PlannerWorkspace initialData={{ ...data, timeZone: 'Asia/Jakarta' }} reminderCues={[]} todayKey={todayKey} initialOrientation="vertical" initialView="week" />;
  const { rerender } = render(planner('2026-08-24'));
  act(() => { vi.advanceTimersByTime(30_000); });
  expect(navigation.refresh).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(120_000); });
  expect(navigation.refresh).toHaveBeenCalledTimes(1);
  rerender(planner('2026-08-25'));
  expect(document.querySelector('.planner-now-line')?.closest('[data-date]')).toHaveAttribute('data-date', '2026-08-25');
});

describe('PlannerWorkspace late block badges', () => {
  // Today is Wed 2026-08-26; the loaded week starts Mon 2026-08-24.
  const TODAY = '2026-08-26';
  const occurrenceOf = (kind: 'task' | 'habit', blockId: string, dateKey: string, title: string): PlannerOccurrence => ({
    id: `${blockId}:${dateKey}`, occurrenceKey: `${kind}:${blockId}:${dateKey}`, kind, sourceId: blockId, title,
    dateKey, endDateKey: dateKey, isAllDay: false, startTime: '09:00', durationMinutes: 60, colorToken: 'blue',
    calendarId: null, reminderOffsets: [],
  });
  const taskBlock = { id: 'tb', user_id: 'user', source_type: 'task' as const, task_id: 'a', habit_id: null, start_date: '2026-08-24', start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
  const habitBlock = { ...taskBlock, id: 'hb', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-01' };
  const card = (title: string, dateKey: string) => screen.getByRole('button', { name: new RegExp(`^${title}, ${dateKey} at`) });
  const renderWeek = (overrides: Partial<PlannerWeekData>) =>
    render(<PlannerWorkspace initialData={{ ...data, selectedDateKey: TODAY, ...overrides }} reminderCues={[]} todayKey={TODAY} initialOrientation="vertical" initialView="week" />);

  it('late task block in Planner shows badge', () => {
    renderWeek({ blocks: [taskBlock], occurrences: [occurrenceOf('task', 'tb', '2026-08-24', 'Write report')], completedBlockTaskIds: [], habitBlockLateness: {} });
    expect(card('Write report', '2026-08-24')).toHaveTextContent('Late 2d');
    expect(card('Write report', '2026-08-24')).toHaveAccessibleName(/late 2 days/);
  });

  it('done task block shows none', () => {
    renderWeek({ blocks: [taskBlock], occurrences: [occurrenceOf('task', 'tb', '2026-08-24', 'Write report')], completedBlockTaskIds: ['a'], habitBlockLateness: {} });
    expect(card('Write report', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
  });

  it('task block today or without loaded state shows none', () => {
    renderWeek({ blocks: [{ ...taskBlock, start_date: TODAY }], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')], completedBlockTaskIds: [], habitBlockLateness: {} });
    expect(card('Write report', TODAY)).not.toHaveTextContent(/Late \d+d/);
  });

  it('habit block badge equals the push day count for its habit', () => {
    // This block's own undone run starts 08-25; another block of the same habit has been late since 08-23,
    // so push nudges the habit as "Late 3 days" and this block's late occurrences show the same N.
    const lateness = { hb: { runStart: '2026-08-25', lateSince: '2026-08-23' } };
    const expected = daysLate(lateness.hb.lateSince, TODAY);
    expect(expected).toBe(3);
    renderWeek({
      blocks: [habitBlock], blockHabits: [habit('h1')], completedBlockTaskIds: [], habitBlockLateness: lateness,
      occurrences: ['2026-08-24', '2026-08-25', TODAY].map((dateKey) => occurrenceOf('habit', 'hb', dateKey, 'Habit h1')),
    });
    expect(card('Habit h1', '2026-08-25')).toHaveTextContent(`Late ${expected}d`);
    // Before the block's own run (done) and today (not late yet) show none.
    expect(card('Habit h1', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
    expect(card('Habit h1', TODAY)).not.toHaveTextContent(/Late \d+d/);
  });

  it('late badges skip break days, and show none while today is a break day', () => {
    const occurrences = [occurrenceOf('task', 'tb', '2026-08-24', 'Write report')];
    const { unmount } = renderWeek({ blocks: [taskBlock], occurrences, completedBlockTaskIds: [], habitBlockLateness: {}, breakDays: ['2026-08-25'] });
    expect(card('Write report', '2026-08-24')).toHaveTextContent('Late 1d');
    unmount();
    renderWeek({ blocks: [taskBlock], occurrences, completedBlockTaskIds: [], habitBlockLateness: {}, breakDays: [TODAY] });
    expect(card('Write report', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
  });

  it('hides badges on break-day and one-off occurrences, retaining the repeating block badge on other dates', () => {
    const once = { ...habitBlock, id: 'once', is_one_off: true };
    renderWeek({
      blocks: [habitBlock, once], blockHabits: [habit('h1')],
      habitBlockLateness: { hb: { runStart: '2026-08-23', lateSince: '2026-08-23' }, once: { runStart: '2026-08-23', lateSince: '2026-08-23' } },
      occurrences: [
        { ...occurrenceOf('habit', 'hb', '2026-08-24', 'Break occurrence'), isBreakDay: true },
        occurrenceOf('habit', 'hb', '2026-08-25', 'Regular occurrence'),
        { ...occurrenceOf('habit', 'once', '2026-08-24', 'One-off occurrence'), isOneOff: true },
      ],
    });
    expect(card('Break occurrence', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
    expect(card('One-off occurrence', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
    expect(card('Regular occurrence', '2026-08-25')).toHaveTextContent('Late 3d');
  });

  it('habit block that is not late shows none', () => {
    renderWeek({ blocks: [habitBlock], blockHabits: [habit('h1')], completedBlockTaskIds: [], habitBlockLateness: {}, occurrences: [occurrenceOf('habit', 'hb', '2026-08-24', 'Habit h1'), occurrenceOf('habit', 'hb', '2026-08-25', 'Habit h1')] });
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });
});


describe('PlannerWorkspace block completion', () => {
  const TODAY = '2026-08-26';
  // jsdom has no pointer capture; pressing a draggable block card calls setPointerCapture.
  const pointerCapture = ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'] as const;
  const originalPointerCapture = pointerCapture.map((name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const);
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
    for (const name of pointerCapture) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, writable: true, value: name === 'hasPointerCapture' ? () => false : () => {} });
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const [name, descriptor] of originalPointerCapture) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    }
  });
  const occurrenceOf = (kind: 'task' | 'habit', blockId: string, dateKey: string, title: string): PlannerOccurrence => ({
    id: `${blockId}:${dateKey}`, occurrenceKey: `${kind}:${blockId}:${dateKey}`, kind, sourceId: blockId, title,
    dateKey, endDateKey: dateKey, isAllDay: false, startTime: '09:00', durationMinutes: 60, colorToken: 'blue',
    calendarId: null, reminderOffsets: [],
  });
  const taskBlock = (dateKey: string) => ({ id: 'tb', user_id: 'user', source_type: 'task' as const, task_id: 'a', habit_id: null, start_date: dateKey, start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' });
  const habitBlock = { ...taskBlock('2026-08-01'), id: 'hb', source_type: 'habit' as const, task_id: null, habit_id: 'h1' };
  const taskStatus = (overrides: Partial<NonNullable<PlannerWeekData['blockTaskStatus']>[string]> = {}) => ({
    a: { id: 'a', name: 'Write report', task_date: '2026-08-24', type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null,
      completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, state_date: null, done: false, ...overrides },
  });
  const props = (overrides: Partial<PlannerWeekData>) => ({ initialData: { ...data, selectedDateKey: TODAY, ...overrides }, reminderCues: [], todayKey: TODAY, initialOrientation: 'vertical' as const, initialView: 'week' as const });
  const card = (title: string, dateKey: string) => screen.getByRole('button', { name: new RegExp(`^${title}, ${dateKey} at`) });
  const openEditor = async (title: string, dateKey: string, dialogName: string) => {
    fireEvent.keyDown(card(title, dateKey), { key: 'Enter' });
    return screen.findByRole('dialog', { name: dialogName });
  };

  it('draws no completion mark on any block', () => {
    const habitCompletions = { [`h1:${TODAY}`]: { id: 'c', habit_id: 'h1', completed_date: TODAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', done: true } };
    render(<PlannerWorkspace {...props({ blocks: [habitBlock, { ...taskBlock(TODAY), start_time: '11:00' }], blockHabits: [habit('h1')], habitCompletions, blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences: [occurrenceOf('habit', 'hb', TODAY, 'Habit h1'), { ...occurrenceOf('task', 'tb', TODAY, 'Write report'), startTime: '11:00' }] })} />);
    expect(document.querySelector('.planner-occurrence .status-mark')).toBeNull();
    expect(document.querySelector('.planner-occurrence button')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Mark done|Done)$/ })).toBeNull();
  });

  it('seeds the editor from the loaded completion for the block date, shows the done block muted, and unticks with completed: false', async () => {
    completions.recordCompletion.mockClear();
    const habitCompletions = { [`h1:${TODAY}`]: { id: 'c', habit_id: 'h1', completed_date: TODAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', done: true } };
    render(<PlannerWorkspace {...props({ blocks: [habitBlock], blockHabits: [habit('h1')], habitCompletions, occurrences: [occurrenceOf('habit', 'hb', '2026-08-25', 'Habit h1'), occurrenceOf('habit', 'hb', TODAY, 'Habit h1')] })} />);
    // Only today's occurrence has a completion; yesterday's stays not done.
    expect(card('Habit h1', TODAY)).toHaveClass('is-done');
    expect(card('Habit h1', '2026-08-25')).not.toHaveClass('is-done');
    await openEditor('Habit h1', TODAY, 'Edit habit block');
    const markDone = screen.getByRole('button', { name: 'Mark done' });
    expect(markDone).toHaveAttribute('aria-pressed', 'true');
    expect(markDone).toHaveTextContent('Done');
    fireEvent.click(markDone);
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', dateKey: TODAY, completed: false }));
    await waitFor(() => expect(markDone).not.toBeDisabled());
  });

  it('shows no done control in the editor when the completions read failed', async () => {
    render(<PlannerWorkspace {...props({ blocks: [habitBlock], blockHabits: [{ ...habit('h1'), type: 'count' as const, target_value: 8 }], habitCompletions: undefined, occurrences: [occurrenceOf('habit', 'hb', TODAY, 'Habit h1')] })} />);
    await openEditor('Habit h1', TODAY, 'Edit habit block');
    expect(screen.queryByRole('button', { name: /^(Mark done|Done)$/ })).toBeNull();
    expect(document.querySelector('.status-mark')).toBeNull();
  });

  it('a future-dated task block ticks for today from its editor, which stays open', async () => {
    dayTasks.setDayTaskCompleted.mockClear();
    navigation.refresh.mockClear();
    render(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-29')], blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', '2026-08-29', 'Write report')] })} />);
    await openEditor('Write report', '2026-08-29', 'Edit work session');
    expect(screen.queryByText('Future days can’t be marked done yet.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('a', TODAY, true);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Mark done' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('dialog', { name: 'Edit work session' })).toBeInTheDocument();
    // The day-task action revalidates the planner itself.
    expect(navigation.refresh).not.toHaveBeenCalled();
  });

  it('shows a done task block as done, and updates the block, badge and editor when fresh data arrives', async () => {
    const occurrences = [occurrenceOf('task', 'tb', '2026-08-24', 'Write report')];
    const { rerender } = render(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-24')], blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences })} />);
    expect(card('Write report', '2026-08-24')).toHaveTextContent('Late 2d');
    expect(card('Write report', '2026-08-24')).not.toHaveClass('is-done');
    await openEditor('Write report', '2026-08-24', 'Edit work session');
    expect(screen.getByRole('button', { name: 'Mark done' })).toHaveAttribute('aria-pressed', 'false');
    rerender(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-24')], blockTaskStatus: taskStatus({ completed_at: '2026-08-26T10:00:00Z', done: true }), completedBlockTaskIds: ['a'], occurrences })} />);
    expect(card('Write report', '2026-08-24')).not.toHaveTextContent(/Late \d+d/);
    expect(card('Write report', '2026-08-24')).toHaveClass('is-done');
    expect(screen.getByRole('button', { name: 'Mark done' })).toHaveAttribute('aria-pressed', 'true');
  });

  const trackStatus = (id: string, name: string) => ({ id, name, task_date: TODAY, type: 'track' as const, target_value: 5, target_unit: 'pages', current_value: 1,
    completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, state_date: null, done: false });

  it('the log popover opens over the editor; presses and keys in it leave the editor alone, and Escape closes only the popover', async () => {
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], blockTaskStatus: { a: trackStatus('a', 'Write report') }, completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    const editor = await openEditor('Write report', TODAY, 'Edit work session');
    fireEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    const popover = screen.getByRole('dialog', { name: 'Log Write report' });
    const input = screen.getByRole('textbox', { name: 'Write report value' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.pointerDown(popover);
    fireEvent.click(popover);
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: ' ' });
    expect(screen.getAllByRole('dialog')).toEqual([editor, popover]);
    expect(input).toHaveValue('2');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getAllByRole('dialog')).toEqual([editor]);
    expect(screen.getByRole('button', { name: 'Mark done' })).toHaveFocus();
  });

  it('pressing elsewhere in the editor closes an open popover but not the editor', async () => {
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], blockTaskStatus: { a: trackStatus('a', 'Write report') }, completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    const editor = await openEditor('Write report', TODAY, 'Edit work session');
    fireEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(screen.getByRole('dialog', { name: 'Log Write report' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByLabelText('Duration (minutes)'));
    expect(screen.getAllByRole('dialog')).toEqual([editor]);
  });

  it('shows no done control for a task block without a loaded status', async () => {
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    await openEditor('Write report', TODAY, 'Edit work session');
    expect(screen.queryByRole('button', { name: /^(Mark done|Done)$/ })).toBeNull();
  });
});

describe('PlannerWorkspace editor conflicts', () => {
  const DAY = '2026-08-24';
  const timed = (kind: PlannerOccurrence['kind'], sourceId: string, title: string, startTime: string, durationMinutes: number): PlannerOccurrence => ({
    id: `${sourceId}:${DAY}`, occurrenceKey: `${kind}:${sourceId}:${DAY}`, kind, sourceId, title,
    dateKey: DAY, endDateKey: DAY, isAllDay: false, startTime, durationMinutes, colorToken: 'blue',
    calendarId: null, reminderOffsets: [],
  });
  const habitBlock = { id: 'hb', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: DAY, start_time: '09:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '' };
  const renderDay = (overrides: Partial<PlannerWeekData>) =>
    render(<PlannerWorkspace initialData={{ ...data, ...overrides }} reminderCues={[]} todayKey={DAY} initialOrientation="vertical" initialView="day" />);
  const openBlock = async (title: string) => {
    fireEvent.keyDown(screen.getByRole('button', { name: new RegExp(`^${title}, ${DAY} at`) }), { key: 'Enter' });
    return screen.findByRole('dialog', { name: 'Edit habit block' });
  };
  const newEventAtSix = async () => {
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /^Timeline for/ }), { key: 'Enter' });
    return screen.findByRole('dialog', { name: 'New event' });
  };

  it('names what a new event draft clashes with and clears when moved to a free time', async () => {
    renderDay({ occurrences: [timed('task', 'tb', 'Write report', '06:30', 60)] });
    const dialog = await newEventAtSix();
    expect(dialog).toContainElement(screen.getByRole('status'));
    expect(screen.getByRole('status')).toHaveTextContent('Clashes with Write report. You can still save.');
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '08:00' } });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('lists two clashes by name and summarises three or more', async () => {
    renderDay({ occurrences: [timed('task', 'tb', 'Write report', '06:00', 30), timed('habit', 'hb', 'Read', '06:15', 30), timed('event', 'ev', 'Team sync', '06:30', 30)] });
    await newEventAtSix();
    expect(screen.getByRole('status')).toHaveTextContent('Clashes with Write report, Read and 1 more. You can still save.');
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '30' } });
    expect(screen.getByRole('status')).toHaveTextContent('Clashes with Write report and Read. You can still save.');
  });

  it('shows a live clash in a habit block editor and clears it when the block moves', async () => {
    renderDay({ blocks: [habitBlock], blockHabits: [habit('h1')], occurrences: [timed('habit', 'hb', 'Read', '09:00', 30), timed('event', 'ev', 'Team sync', '09:15', 30)] });
    await openBlock('Read');
    expect(screen.getByRole('status')).toHaveTextContent('Clashes with Team sync. You can still save.');
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '10:00' } });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no clash between a habit block and a task block', async () => {
    renderDay({ blocks: [habitBlock], blockHabits: [habit('h1')], occurrences: [timed('habit', 'hb', 'Read', '09:00', 30), timed('task', 'tb', 'Write report', '09:00', 60)] });
    await openBlock('Read');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opens a block editor without focusing the Mark done button', async () => {
    renderDay({ blocks: [habitBlock], blockHabits: [habit('h1')], occurrences: [timed('habit', 'hb', 'Read', '09:00', 30)] });
    const dialog = await openBlock('Read');
    const markDone = screen.getByRole('button', { name: 'Mark done' });
    expect(markDone).not.toHaveFocus();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('uses 5-minute steps for times and durations in the event and block editors', async () => {
    renderDay({ blocks: [habitBlock], blockHabits: [habit('h1')], occurrences: [timed('habit', 'hb', 'Read', '09:00', 30)] });
    const eventDialog = await newEventAtSix();
    expect(within(eventDialog).getByLabelText('Start time')).toHaveAttribute('step', '300');
    expect(within(eventDialog).getByLabelText('Minutes')).toHaveAttribute('step', '5');
    expect(within(eventDialog).getByLabelText('Minutes')).toHaveAttribute('min', '5');
    fireEvent.click(within(eventDialog).getByRole('button', { name: 'Cancel' }));
    await openBlock('Read');
    expect(screen.getByLabelText('Start time')).toHaveAttribute('step', '300');
    expect(screen.getByLabelText('Duration (minutes)')).toHaveAttribute('step', '5');
    expect(screen.getByLabelText('Duration (minutes)')).toHaveAttribute('min', '5');
  });

  it('blocks an off-step event duration with an inline error, then saves a valid one', async () => {
    actions.createPlannerEvent.mockClear();
    renderDay({ occurrences: [] });
    const dialog = await newEventAtSix();
    const minutes = within(dialog).getByLabelText('Minutes');
    fireEvent.change(minutes, { target: { value: '7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    const message = await within(dialog).findByText('Duration must use 5-minute steps.');
    expect(actions.createPlannerEvent).not.toHaveBeenCalled();
    expect(minutes).toHaveAttribute('aria-invalid', 'true');
    expect(minutes).toHaveAttribute('aria-describedby', message.id);
    expect(minutes).toHaveFocus();
    fireEvent.change(minutes, { target: { value: '10' } });
    expect(within(dialog).queryByText('Duration must use 5-minute steps.')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    await vi.waitFor(() => expect(actions.createPlannerEvent).toHaveBeenCalledWith(expect.objectContaining({ durationMinutes: 10 })));
  });

  it('blocks an off-step block duration with an inline error, then saves a valid one', async () => {
    actions.updatePlannerBlock.mockClear();
    renderDay({ blocks: [habitBlock], blockHabits: [habit('h1')], occurrences: [timed('habit', 'hb', 'Read', '09:00', 30)] });
    await openBlock('Read');
    const duration = screen.getByLabelText('Duration (minutes)');
    fireEvent.change(duration, { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const message = await screen.findByText('Duration must use 5-minute steps.');
    expect(actions.updatePlannerBlock).not.toHaveBeenCalled();
    expect(duration).toHaveAttribute('aria-invalid', 'true');
    expect(duration).toHaveAttribute('aria-describedby', message.id);
    expect(duration).toHaveFocus();
    fireEvent.change(duration, { target: { value: '10' } });
    expect(screen.queryByText('Duration must use 5-minute steps.')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('hb', expect.objectContaining({ durationMinutes: 10 })));
  });
});

describe('PlannerWorkspace time grid zoom', () => {
  const DAY = '2026-08-24';
  const block: PlannerOccurrence = {
    id: `ev:${DAY}`, occurrenceKey: `event:ev:${DAY}`, kind: 'event', sourceId: 'ev', title: 'Standup',
    dateKey: DAY, endDateKey: DAY, isAllDay: false, startTime: '07:00', durationMinutes: 60, colorToken: 'blue',
    calendarId: null, reminderOffsets: [],
  };
  const renderPlanner = () => render(<PlannerWorkspace initialData={{ ...data, occurrences: [block] }} reminderCues={[]} todayKey={DAY} initialOrientation="vertical" initialView="day" />);
  afterEach(() => window.localStorage.clear());

  it('offers Compact, Normal and Zoomed in as a labelled pressed-state group, Normal by default', () => {
    renderPlanner();
    const group = screen.getByRole('group', { name: 'Time grid' });
    expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['Compact', 'Normal', 'Zoomed in']);
    expect(within(group).getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^Standup,/ }).style.height).toBe('64px');
  });

  it('resizes the grid and remembers the level on this device', () => {
    const { unmount } = renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Zoomed in' }));
    expect(screen.getByRole('button', { name: 'Zoomed in' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Standup,/ }).style).toMatchObject({ top: '896px', height: '128px' });
    expect(window.localStorage.getItem('remy-planner-zoom')).toBe('zoomed');
    unmount();
    renderPlanner();
    expect(screen.getByRole('button', { name: 'Zoomed in' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Compact' }));
    expect(screen.getByRole('button', { name: /^Standup,/ }).style).toMatchObject({ top: '280px', height: '40px' });
  });

  it('ignores an unknown stored level', () => {
    window.localStorage.setItem('remy-planner-zoom', 'huge');
    renderPlanner();
    expect(screen.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('PlannerWorkspace drag to reschedule', () => {
  function stubPointerEvents() {
    const win = window as unknown as { PointerEvent?: typeof MouseEvent };
    const original = win.PointerEvent;
    win.PointerEvent = class extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; }
    };
    onTestFinished(() => { win.PointerEvent = original; });
  }
  const movedOccurrence = (originalDate: string, dateKey: string): PlannerOccurrence => ({
    id: `blk:${originalDate}`, occurrenceKey: `habit:blk:${originalDate}`, kind: 'habit', sourceId: 'blk', title: 'Stretch',
    dateKey, endDateKey: dateKey, isAllDay: false, startTime: '09:00', durationMinutes: 30, colorToken: 'forest',
    calendarId: null, reminderOffsets: [],
  });

  function dragCard() {
    const block = screen.getByRole('button', { name: /^Stretch,.*drag to reschedule/ });
    block.setPointerCapture = vi.fn();
    stubPointerEvents();
    // Normal zoom draws 64px per hour.
    fireEvent.pointerDown(block, { pointerId: 1, clientY: 100 });
    fireEvent.pointerMove(block, { pointerId: 1, clientY: 164 });
    fireEvent.pointerUp(block, { pointerId: 1, clientY: 164 });
  }

  async function drag(occurrence: PlannerOccurrence, answer: () => Promise<{ data: null; error: string | null }> = async () => ({ data: null, error: null })) {
    const { setPlannerBlockException } = await import('@/actions/planner');
    const save = vi.mocked(setPlannerBlockException);
    save.mockReset();
    save.mockImplementation(answer);
    render(<PlannerWorkspace initialData={{ ...data, occurrences: [occurrence] }} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    dragCard();
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save;
  }

  it.each([
    ['a refused save', () => Promise.resolve({ data: null, error: 'Planner block not found.' }), 'Couldn’t move Stretch. Planner block not found.'],
    ['a lost connection', () => Promise.reject(new Error('fetch failed')), 'Couldn’t move Stretch. Check your connection and try again.'],
  ])('says so when a drag ends in %s', async (_case, answer, message) => {
    await drag(movedOccurrence('2026-08-25', '2026-08-25'), answer);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('says so when dragging an event fails', async () => {
    const { updatePlannerEvent } = await import('@/actions/planner');
    vi.mocked(updatePlannerEvent).mockResolvedValueOnce({ data: null, error: 'Event not found.' });
    const event: PlannerEvent = { id: 'ev', user_id: 'user', calendar_id: 'c', title: 'Stretch', is_all_day: false, start_date: '2026-08-25', start_time: '09:00', duration_minutes: 30, all_day_duration_days: 1, location: null, notes: null, recurrence: null, recurrence_until: null, reminder_offsets: [], created_at: '', updated_at: '' };
    render(<PlannerWorkspace initialData={{ ...data, events: [event], occurrences: [{ ...movedOccurrence('2026-08-25', '2026-08-25'), occurrenceKey: 'event:ev:2026-08-25', kind: 'event', sourceId: 'ev' }] }} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="week" />);
    dragCard();
    expect(await screen.findByText('Couldn’t move Stretch. Event not found.')).toBeInTheDocument();
  });

  it('keeps the day an occurrence was moved to when its time is dragged', async () => {
    const save = await drag(movedOccurrence('2026-08-25', '2026-08-26'));
    expect(save).toHaveBeenCalledWith('blk', '2026-08-25', expect.objectContaining({ movedDate: '2026-08-26', startTime: '10:00' }));
  });

  it('writes no moved date when the occurrence is on its original day', async () => {
    const save = await drag(movedOccurrence('2026-08-25', '2026-08-25'));
    expect(save).toHaveBeenCalledWith('blk', '2026-08-25', expect.objectContaining({ movedDate: null, startTime: '10:00' }));
  });
});

describe('PlannerWorkspace event editor', () => {
  const DAY = '2026-08-24';
  const calendar = (id: string, name: string): PlannerCalendar => ({ id, user_id: 'user', name, color_token: 'sage', position: 0, is_default: id === 'c1', is_visible: true, is_private: false, created_at: '', updated_at: '' });
  const series: PlannerEvent = {
    id: 'ev', user_id: 'user', calendar_id: 'c1', title: 'Class', is_all_day: false, start_date: DAY, start_time: '08:00', duration_minutes: 60, all_day_duration_days: 1,
    location: 'Series room', notes: 'Series notes', recurrence: { frequency: 'DAILY', interval: 1 }, recurrence_until: null, reminder_offsets: [10], created_at: '', updated_at: '',
  };
  const shown: PlannerOccurrence = {
    id: `ev:${DAY}`, occurrenceKey: `event:ev:${DAY}`, kind: 'event', sourceId: 'ev', title: 'Class', dateKey: DAY, endDateKey: DAY, isAllDay: false,
    startTime: '08:00', durationMinutes: 60, colorToken: 'sage', calendarId: 'c1', location: 'Series room', notes: 'Series notes', reminderOffsets: [10],
  };
  const openEditor = async (event: Partial<PlannerEvent> = {}, occurrence: Partial<PlannerOccurrence> = {}) => {
    const { updatePlannerEvent } = await import('@/actions/planner');
    const save = vi.mocked(updatePlannerEvent).mockReset().mockResolvedValue({ data: null, error: null });
    const item = { ...shown, ...occurrence };
    render(<PlannerWorkspace initialData={{ ...data, calendars: [calendar('c1', 'Personal'), calendar('c2', 'Work')], events: [{ ...series, ...event }], occurrences: [item] }} reminderCues={[]} todayKey={DAY} initialOrientation="vertical" initialView="day" />);
    if (item.isAllDay) fireEvent.click(screen.getAllByRole('button', { name: /^Class/ })[0]);
    else fireEvent.keyDown(screen.getByRole('button', { name: /^Class,/ }), { key: 'Enter' });
    return { dialog: within(await screen.findByRole('dialog', { name: 'Edit event' })), save };
  };

  it('keeps this day’s own notes and a cleared location when only the time is changed', async () => {
    const { dialog, save } = await openEditor({}, { location: null, notes: 'Only today' });
    expect(dialog.getByLabelText('Notes')).toHaveValue('Only today');
    expect(dialog.getByLabelText('Location')).toHaveValue('');
    fireEvent.change(dialog.getByLabelText('Start time'), { target: { value: '09:00' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('ev', expect.objectContaining({ startTime: '09:00', notes: 'Only today', location: '' }), 'occurrence', DAY));
  });

  it('opens an all-day occurrence with its own length', async () => {
    const { dialog } = await openEditor({ is_all_day: true, start_time: null, duration_minutes: null }, { isAllDay: true, startTime: null, durationMinutes: null, endDateKey: '2026-08-26' });
    expect(dialog.getByLabelText('Days')).toHaveValue(3);
  });

  it('locks all-day, calendar and reminders for one occurrence and puts back what was changed for the series', async () => {
    const { dialog, save } = await openEditor();
    const allDay = dialog.getByRole('switch', { name: 'All-day event' });
    const calendarField = dialog.getByRole('combobox', { name: /Calendar/ });
    const reminder = dialog.getByRole('checkbox', { name: '10 min' });
    const chooseScope = (name: string) => {
      fireEvent.click(dialog.getByRole('combobox', { name: /Apply changes to/ }));
      fireEvent.click(screen.getByRole('option', { name }));
    };
    const hint = 'Repeat, all-day, calendar and reminders apply to every time. Choose “Entire series” to change them.';
    for (const field of [allDay, calendarField, reminder]) expect(field).toBeDisabled();
    expect(dialog.getByText(hint)).toBeInTheDocument();
    chooseScope('Entire series');
    for (const field of [allDay, calendarField, reminder]) expect(field).toBeEnabled();
    expect(dialog.queryByText(hint)).toBeNull();
    fireEvent.click(allDay);
    fireEvent.click(reminder);
    chooseScope('This occurrence');
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('ev', expect.objectContaining({ isAllDay: false, calendarId: 'c1', reminderOffsets: [10] }), 'occurrence', DAY));
  });

  it('sends each mode its own reminders when an event switches to all-day and back', async () => {
    const { dialog, save } = await openEditor({ recurrence: null });
    const allDay = dialog.getByRole('switch', { name: 'All-day event' });
    fireEvent.click(allDay);
    fireEvent.click(dialog.getByRole('button', { name: 'Add the day before reminder' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save.mock.calls[0]?.[1]).toMatchObject({ isAllDay: true, reminderOffsets: [240] }));
  });

  it('keeps the timed reminders of an event after a round trip through all-day', async () => {
    const { dialog, save } = await openEditor({ recurrence: null });
    const allDay = dialog.getByRole('switch', { name: 'All-day event' });
    fireEvent.click(allDay);
    fireEvent.click(allDay);
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save.mock.calls[0]?.[1]).toMatchObject({ isAllDay: false, startTime: '08:00', durationMinutes: 60, reminderOffsets: [10] }));
  });

  it('keeps the form open with an error when the request never arrives', async () => {
    const { dialog, save } = await openEditor();
    save.mockRejectedValueOnce(new Error('fetch failed'));
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Check your connection and try again.');
  });

  it.each([
    ['is refused', () => Promise.resolve({ data: null, error: 'Something went wrong.' }), 'Couldn’t change Personal. Something went wrong.'],
    ['never arrives', () => Promise.reject(new Error('fetch failed')), 'Couldn’t change Personal. Check your connection and try again.'],
  ])('says so when hiding a calendar %s', async (_case, answer, message) => {
    const { setPlannerCalendarVisibility } = await import('@/actions/planner');
    vi.mocked(setPlannerCalendarVisibility).mockImplementationOnce(answer);
    render(<PlannerWorkspace initialData={{ ...data, calendars: [calendar('c1', 'Personal')] }} reminderCues={[]} todayKey={DAY} initialOrientation="vertical" initialView="day" />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('checkbox', { name: 'Personal' })).toBeChecked();
  });
});
