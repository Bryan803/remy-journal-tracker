import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import type { PlannerOccurrence, PlannerWeekData } from '@/types/planner';
import type { DayTask, Habit } from '@/types/database';

const actions = vi.hoisted(() => ({ updatePlannerBlock: vi.fn(async () => ({ data: null, error: null })) }));
const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
  usePathname: () => '/planner',
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/actions/planner', () => ({
  createPlannerBlock: vi.fn(), createPlannerCalendar: vi.fn(), createPlannerEvent: vi.fn(),
  deletePlannerBlock: vi.fn(), deletePlannerCalendar: vi.fn(), deletePlannerEvent: vi.fn(),
  savePlannerDayLog: vi.fn(), setPlannerBlockException: vi.fn(), setPlannerCalendarVisibility: vi.fn(),
  startPlannerDayLog: vi.fn(), switchPlannerDayLogTemplate: vi.fn(), updatePlannerCalendar: vi.fn(),
  updatePlannerEvent: vi.fn(), updatePlannerBlock: actions.updatePlannerBlock,
}));
const completions = vi.hoisted(() => ({ recordCompletion: vi.fn(async () => ({ data: {}, error: null })) }));
vi.mock('@/lib/habits/completions', () => completions);

const task = (id: string): DayTask => ({
  id, user_id: 'user', name: `Task ${id}`, task_date: '2026-08-24', type: 'yes_no',
  target_value: null, target_unit: null, current_value: null, completed_time: null,
  submitted_at: null, completed_at: null, created_at: '', updated_at: '',
});
const habit = (id: string): Habit => ({
  id, user_id: 'user', category_id: null, name: `Habit ${id}`, description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, created_at: '2026-08-01T00:00:00Z', updated_at: '',
});

const data: PlannerWeekData = {
  startDateKey: '2026-08-24', endDateKey: '2026-08-30', selectedDateKey: '2026-08-24', timeZone: 'UTC',
  calendars: [], externalConnections: [], externalCalendars: [], events: [], eventExceptions: [],
  blocks: [], blockExceptions: [], occurrences: [],
  openTasks: [task('a'), task('b')], dueHabits: [habit('x'), habit('y')], blockHabits: [], noteReminders: [],
  journalExists: false, dayLog: null, dayLogTemplate: null, logTemplates: [], privateLogNotice: false,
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
});
