import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import type { PlannerOccurrence, PlannerWeekData } from '@/types/planner';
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
  savePlannerDayLog: vi.fn(), setPlannerBlockException: vi.fn(), setPlannerCalendarVisibility: vi.fn(),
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

  it('completes a yes/no habit from its timeline block', () => {
    const yesNoHabit = habit('h1');
    const blockOccurrence = (dateKey: string): PlannerOccurrence => ({
      id: `blk:${dateKey}`, occurrenceKey: `habit:blk:${dateKey}`, kind: 'habit', sourceId: 'blk', title: 'Clock-In Kerja',
      dateKey, endDateKey: dateKey, isAllDay: false, startTime: '08:00', durationMinutes: 30, colorToken: 'forest',
      calendarId: null, reminderOffsets: [],
    });
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-24', start_time: '08:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' };
    const withBlock = { ...data, blocks: [block], blockHabits: [yesNoHabit], occurrences: [blockOccurrence('2026-08-24')] };
    completions.recordCompletion.mockClear();
    render(<PlannerWorkspace initialData={withBlock} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    screen.getByRole('button', { name: /Mark Habit h1 complete/ }).click();
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', dateKey: '2026-08-24', completed: true }));
  });

  it('marks a future-dated habit block read-only with no completion button', () => {
    const yesNoHabit = habit('h1');
    const blockOccurrence: PlannerOccurrence = {
      id: 'blk:f', occurrenceKey: 'habit:blk:2026-08-30', kind: 'habit', sourceId: 'blk', title: 'Clock-In Kerja',
      dateKey: '2026-08-30', endDateKey: '2026-08-30', isAllDay: false, startTime: '08:00', durationMinutes: 30, colorToken: 'forest',
      calendarId: null, reminderOffsets: [],
    };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-30', start_time: '08:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' };
    const future = { ...data, selectedDateKey: '2026-08-30', blocks: [block], blockHabits: [yesNoHabit], occurrences: [blockOccurrence] };
    render(<PlannerWorkspace initialData={future} reminderCues={[]} todayKey="2026-08-24" initialOrientation="vertical" initialView="day" />);
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark Habit h1 complete/ })).toBeNull();
  });

  it('opens a planned habit block in the full editor and saves reminders for all future times', async () => {
    const occurrence: PlannerOccurrence = {
      id: 'blk:2026-08-24', occurrenceKey: 'habit:blk:2026-08-24', kind: 'habit', sourceId: 'blk', title: 'Read',
      dateKey: '2026-08-24', endDateKey: '2026-08-24', isAllDay: false, startTime: '21:00', durationMinutes: 20, colorToken: 'blue',
      calendarId: null, reminderOffsets: [10],
    };
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-01', start_time: '21:00', duration_minutes: 20, reminder_offsets: [10], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' };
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
    const block = { id: 'blk', user_id: 'user', source_type: 'habit' as const, task_id: null, habit_id: 'h1', start_date: '2026-08-01', start_time: '21:00', duration_minutes: 20, reminder_offsets: offsets, quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' };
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
    expect(screen.getByRole('checkbox', { name: '45 min' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '2 h' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '90 min after' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: '45 min' }));
    expect(screen.queryByRole('checkbox', { name: '45 min' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('blk', expect.objectContaining({ reminderOffsets: [120, -90] })));
  });

  it('groups are labelled', async () => {
    await editHabitBlock([]);
    expect(screen.getByRole('group', { name: 'Before' })).toContainElement(screen.getByRole('checkbox', { name: '10 min' }));
    expect(screen.getByRole('group', { name: 'After start' })).toContainElement(screen.getByRole('checkbox', { name: '15 min after' }));
  });
});

describe('PlannerWorkspace late block badges', () => {
  // Today is Wed 2026-08-26; the loaded week starts Mon 2026-08-24.
  const TODAY = '2026-08-26';
  const occurrenceOf = (kind: 'task' | 'habit', blockId: string, dateKey: string, title: string): PlannerOccurrence => ({
    id: `${blockId}:${dateKey}`, occurrenceKey: `${kind}:${blockId}:${dateKey}`, kind, sourceId: blockId, title,
    dateKey, endDateKey: dateKey, isAllDay: false, startTime: '09:00', durationMinutes: 60, colorToken: 'blue',
    calendarId: null, reminderOffsets: [],
  });
  const taskBlock = { id: 'tb', user_id: 'user', source_type: 'task' as const, task_id: 'a', habit_id: null, start_date: '2026-08-24', start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' };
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

  it('habit block that is not late shows none', () => {
    renderWeek({ blocks: [habitBlock], blockHabits: [habit('h1')], completedBlockTaskIds: [], habitBlockLateness: {}, occurrences: [occurrenceOf('habit', 'hb', '2026-08-24', 'Habit h1'), occurrenceOf('habit', 'hb', '2026-08-25', 'Habit h1')] });
    expect(screen.queryByText(/Late \d+d/)).toBeNull();
  });
});


describe('PlannerWorkspace block marks', () => {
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
  const taskBlock = (dateKey: string) => ({ id: 'tb', user_id: 'user', source_type: 'task' as const, task_id: 'a', habit_id: null, start_date: dateKey, start_time: '09:00', duration_minutes: 60, reminder_offsets: [], quota_weekdays: [], is_enabled: true, created_at: '', updated_at: '' });
  const habitBlock = { ...taskBlock('2026-08-01'), id: 'hb', source_type: 'habit' as const, task_id: null, habit_id: 'h1' };
  const taskStatus = (overrides: Partial<NonNullable<PlannerWeekData['blockTaskStatus']>[string]> = {}) => ({
    a: { id: 'a', name: 'Write report', task_date: '2026-08-24', type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null,
      completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, state_date: null, done: false, ...overrides },
  });
  const props = (overrides: Partial<PlannerWeekData>) => ({ initialData: { ...data, selectedDateKey: TODAY, ...overrides }, reminderCues: [], todayKey: TODAY, initialOrientation: 'vertical' as const, initialView: 'week' as const });

  it('seeds a habit block from the loaded completion for its date and unticks with completed: false', () => {
    completions.recordCompletion.mockClear();
    const habitCompletions = { [`h1:${TODAY}`]: { id: 'c', habit_id: 'h1', completed_date: TODAY, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', done: true } };
    render(<PlannerWorkspace {...props({ blocks: [habitBlock], blockHabits: [habit('h1')], habitCompletions, occurrences: [occurrenceOf('habit', 'hb', '2026-08-25', 'Habit h1'), occurrenceOf('habit', 'hb', TODAY, 'Habit h1')] })} />);
    // Only today's occurrence has a completion; yesterday's stays not done.
    expect(screen.getAllByRole('button', { name: 'Mark Habit h1 complete' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Habit h1 incomplete' }));
    expect(completions.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'h1', dateKey: TODAY, completed: false }));
  });

  it('shows no habit block mark when the completions read failed', () => {
    render(<PlannerWorkspace {...props({ blocks: [habitBlock], blockHabits: [{ ...habit('h1'), type: 'count' as const, target_value: 8 }], habitCompletions: undefined, occurrences: [occurrenceOf('habit', 'hb', TODAY, 'Habit h1')] })} />);
    expect(screen.queryByRole('button', { name: /^Log Habit h1/ })).toBeNull();
    expect(document.querySelector('.status-mark')).toBeNull();
  });

  it('a future-dated task block shows its status and ticks for today without opening the editor', async () => {
    dayTasks.setDayTaskCompleted.mockClear();
    navigation.refresh.mockClear();
    render(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-29')], blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', '2026-08-29', 'Write report')] })} />);
    expect(screen.queryByText('Planned')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report complete' }));
    expect(dayTasks.setDayTaskCompleted).toHaveBeenCalledWith('a', TODAY, true);
    await screen.findByRole('button', { name: 'Mark Write report incomplete' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(navigation.refresh).not.toHaveBeenCalled();
  });

  it('Enter on a block mark does not open the block editor or a new event', () => {
    dayTasks.setDayTaskCompleted.mockClear();
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    const markButton = screen.getByRole('button', { name: 'Mark Write report complete' });
    fireEvent.keyDown(markButton, { key: 'Enter' });
    fireEvent.keyDown(markButton, { key: ' ' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a done task as done and updates the mark and late badge when fresh data arrives', () => {
    const occurrences = [occurrenceOf('task', 'tb', '2026-08-24', 'Write report')];
    const { rerender } = render(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-24')], blockTaskStatus: taskStatus(), completedBlockTaskIds: [], occurrences })} />);
    const card = () => screen.getByRole('button', { name: /^Write report, 2026-08-24 at/ });
    expect(card()).toHaveTextContent('Late 2d');
    rerender(<PlannerWorkspace {...props({ blocks: [taskBlock('2026-08-24')], blockTaskStatus: taskStatus({ completed_at: '2026-08-26T10:00:00Z', done: true }), completedBlockTaskIds: ['a'], occurrences })} />);
    expect(card()).not.toHaveTextContent(/Late \d+d/);
    expect(screen.getByRole('button', { name: 'Mark Write report incomplete' })).toHaveAttribute('aria-pressed', 'true');
  });

  const trackStatus = (id: string, name: string) => ({ id, name, task_date: TODAY, type: 'track' as const, target_value: 5, target_unit: 'pages', current_value: 1,
    completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, state_date: null, done: false });

  it('clicks, presses and keys inside a block popover reach neither the block nor the timeline', () => {
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], blockTaskStatus: { a: trackStatus('a', 'Write report') }, completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log Write report' }));
    const popover = screen.getByRole('dialog', { name: 'Log Write report' });
    const input = screen.getByRole('textbox', { name: 'Write report value' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Write report value' }));
    fireEvent.pointerDown(popover);
    fireEvent.click(popover);
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: ' ' });
    // Only the popover is open: no block editor, no new-event form.
    expect(screen.getAllByRole('dialog')).toEqual([popover]);
    expect(input).toHaveValue('2');
  });

  it('pressing another block or mark closes an open popover', () => {
    const second = { ...taskBlock(TODAY), id: 'tb2', task_id: 'b', start_time: '11:00' };
    const occurrences = [occurrenceOf('task', 'tb', TODAY, 'Write report'), { ...occurrenceOf('task', 'tb2', TODAY, 'Read chapter'), startTime: '11:00' }];
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY), second], blockTaskStatus: { a: trackStatus('a', 'Write report'), b: trackStatus('b', 'Read chapter') }, completedBlockTaskIds: [], occurrences })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log Write report' }));
    expect(screen.getByRole('dialog', { name: 'Log Write report' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Read chapter, 2026-08-26 at/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Pressing the other block's mark closes this popover and opens only that one.
    fireEvent.click(screen.getByRole('button', { name: 'Log Write report' }));
    const otherMark = screen.getByRole('button', { name: 'Log Read chapter' });
    fireEvent.pointerDown(otherMark);
    fireEvent.click(otherMark);
    expect(screen.getAllByRole('dialog').map((dialog) => dialog.getAttribute('aria-label'))).toEqual(['Log Read chapter']);
  });

  it('renders no mark on a task block without a loaded status', () => {
    render(<PlannerWorkspace {...props({ blocks: [taskBlock(TODAY)], completedBlockTaskIds: [], occurrences: [occurrenceOf('task', 'tb', TODAY, 'Write report')] })} />);
    expect(screen.queryByRole('button', { name: /Mark Write report/ })).toBeNull();
  });
});
