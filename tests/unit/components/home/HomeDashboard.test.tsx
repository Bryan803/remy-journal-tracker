import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';
import { ToastProvider } from '@/components/ui/Toast';
import { endBreakToday } from '@/actions/breaks';
import type { Habit, HabitCompletion } from '@/types/database';

vi.mock('@/components/calendar', () => ({ HabitCalendar: ({ todayKey }: { todayKey: string }) => <div data-testid="calendar-today">{todayKey}</div> }));
vi.mock('@/components/habits', () => ({ TodayHabitList: ({ dateKey, breakDays }: { dateKey: string; breakDays?: readonly string[] }) => <div data-testid="habit-date" data-break-days={(breakDays ?? []).join(',')}>{dateKey}</div> }));
vi.mock('@/actions/breaks', () => ({ endBreakToday: vi.fn() }));
vi.mock('@/components/day-tasks', () => ({ DayTaskList: ({ date }: { date: string }) => <div data-testid="task-date">{date}</div> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: ({ tasks, dayTaskIds, todayKey, loadError }: { tasks: { name: string }[]; dayTaskIds: readonly string[]; todayKey: string; loadError?: boolean }) => <div data-testid="home-tasks-card" data-day-task-ids={dayTaskIds.join(',')} data-today={todayKey} data-load-error={String(Boolean(loadError))}>{tasks.map((task) => task.name).join(',')}</div> }));

const range: CalendarRangeData = { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'Asia/Jakarta', failureThreshold: 65, habits: [], completions: [], signalsByDate: {} };

describe('HomeDashboard', () => {
  it.each([true, false])('counts done off-day work in both sides of its total: done=%s', (completed) => {
    const item: Habit = { id: 'h', user_id: 'user', category_id: null, name: 'Monday habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1] }, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '' };
    const entry: HabitCompletion = { id: 'c', habit_id: 'h', completed_date: '2026-08-18', completed, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' };
    render(<HomeDashboard userId="user" habits={[item]} initialCompletions={[entry]} initialCalendarRange={{ ...range, habits: [item], completions: [entry] }} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    expect(screen.getByText(completed ? '1 of 1 habits complete' : 'A slow day, by design')).toBeInTheDocument();
    expect(screen.getAllByText(completed ? '1/1' : 'Open day')).toHaveLength(2);
  });

  it('uses the selected date for editable content while retaining the real today marker', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-12" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    // The mobile and xl layouts both render in jsdom (media queries do not apply), so content appears twice.
    expect(screen.getAllByTestId('habit-date')[0]).toHaveTextContent('2026-08-12');
    expect(screen.getAllByTestId('task-date')[0]).toHaveTextContent('2026-08-12');
    expect(screen.getAllByTestId('calendar-today')[0]).toHaveTextContent('2026-08-18');
    expect(screen.getByRole('link', { name: 'Write for this day' })).toHaveAttribute('href', '/journal/2026-08-12/edit');
  });

  it('renders the welcome line as the hero title when there is no quote, with no caption', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    const hero = document.getElementById('home-hero-title')!;
    expect(hero.textContent).not.toContain('“');
    expect(screen.queryByText(/^— /)).toBeNull();
  });

  it('shows the quote as the hero title with its caption', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" quote={{ excerpt: 'A calm mind is its own reward.', author: 'Author', source: 'Book' }} />);
    const hero = document.getElementById('home-hero-title')!;
    expect(hero.textContent).toContain('A calm mind is its own reward.');
    expect(screen.getByText('— Author, Book')).toBeVisible();
  });

  it('keeps the first quote when re-rendered with a different quote prop', () => {
    const props = { userId: 'user', habits: [], initialCompletions: [], initialCalendarRange: range, hasJournalEntry: false, reminders: [], dayTasks: [], dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'Asia/Jakarta' };
    const { rerender } = render(<HomeDashboard {...props} quote={{ excerpt: 'First quote.', author: 'A', source: 'B' }} />);
    rerender(<HomeDashboard {...props} quote={{ excerpt: 'Second quote.', author: 'C', source: 'D' }} />);
    const hero = document.getElementById('home-hero-title')!;
    expect(hero.textContent).toContain('First quote.');
    expect(hero.textContent).not.toContain('Second quote.');
  });

  it('clamps a long quote hero and exposes it on request', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" quote={{ excerpt: 'A long thought '.repeat(30), author: 'Author', source: 'Book' }} />);
    const toggle = screen.getByRole('button', { name: 'Show more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById('home-hero-title')!.className).toContain('line-clamp-2');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('home-hero-title')!.className).not.toContain('line-clamp-2');
  });

  it('shows the Tasks card in place of the old backlog card, in both layouts, with the list tasks', () => {
    const listTask = { id: 'task-1', user_id: 'user', name: 'Book dentist', effort: null, rank: 0, is_manually_ranked: false, due_date: null, tags: [], priority: 'normal' as const, note: null, completed_at: null, created_at: '', updated_at: '', items: [], dayTask: null };
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" listTasks={[listTask]} />);
    const cards = screen.getAllByTestId('home-tasks-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Book dentist');
    expect(cards[0]).toHaveAttribute('data-today', '2026-08-18');
    expect(screen.queryByText('Next loose tasks')).toBeNull();
  });

  it('passes a failed tasks read to the Tasks card', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" listTasksError />);
    expect(screen.getAllByTestId('home-tasks-card')[0]).toHaveAttribute('data-load-error', 'true');
  });

  it('tells the Tasks card which day tasks Home already lists, including carried-over ones', () => {
    const dayTask = (id: string, task_date: string) => ({ id, user_id: 'user', name: id, task_date, type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '' });
    const withCarryover = { ...range, signalsByDate: { '2026-08-18': { carryoverTasks: [dayTask('carried', '2026-08-15')] } } } as never;
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={withCarryover} hasJournalEntry={false} reminders={[]} dayTasks={[dayTask('today-1', '2026-08-18')]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    expect(screen.getAllByTestId('home-tasks-card')[0]).toHaveAttribute('data-day-task-ids', 'today-1,carried');
  });

  it('does not render the removed "A page for later" journal card', () => {
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    expect(screen.queryByText('A page for later')).toBeNull();
  });

  it('collapses the one-day card to a single line when every task is complete', () => {
    const completedTask = { id: 't1', user_id: 'user', name: 'Done task', task_date: '2026-08-18', type: 'yes_no' as const, target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: '2026-08-18T00:00:00Z', completed_at: '2026-08-18T00:00:00Z', source_task_id: null, created_at: '', updated_at: '' };
    render(<HomeDashboard userId="user" habits={[]} initialCompletions={[]} initialCalendarRange={range} hasJournalEntry={false} reminders={[]} dayTasks={[completedTask]} dateKey="2026-08-18" todayKey="2026-08-18" timeZone="Asia/Jakarta" />);
    const showButton = screen.getAllByRole('button', { name: /All 1 done · Show/ })[0];
    expect(showButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(showButton);
    // Expanding renders the DayTaskList for that day.
    expect(screen.getAllByTestId('task-date').length).toBeGreaterThan(0);
  });
});

describe('HomeDashboard break card', () => {
  const activeBreak = { id: 'b1', start_date: '2026-08-16', end_date: '2026-08-21', label: 'Trip with friends' };
  const props = { userId: 'user', habits: [], initialCompletions: [], initialCalendarRange: { ...range, breakDays: ['2026-08-16', '2026-08-17', '2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21'] }, hasJournalEntry: false, reminders: [], dayTasks: [], dateKey: '2026-08-18', todayKey: '2026-08-18', timeZone: 'Asia/Jakarta' };
  const card = () => screen.getByRole('region', { name: /On break until/ });

  it('is hidden when no break is active', () => {
    render(<ToastProvider><HomeDashboard {...props} initialCalendarRange={range} /></ToastProvider>);
    expect(screen.queryByText(/On break until/)).toBeNull();
  });

  it('shows the end date, the label and a link to manage breaks', () => {
    render(<ToastProvider><HomeDashboard {...props} activeBreak={activeBreak} /></ToastProvider>);
    expect(card()).toHaveTextContent('On break until Friday 21 August');
    expect(card()).toHaveTextContent('Trip with friends');
    expect(within(card()).getByRole('link', { name: 'Manage breaks' })).toHaveAttribute('href', '/settings/breaks');
  });

  it('marks habits as on break and passes break days to the habit list', () => {
    render(<ToastProvider><HomeDashboard {...props} activeBreak={activeBreak} /></ToastProvider>);
    expect(screen.getAllByText('On break', { selector: 'span' }).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('habit-date')[0].dataset.breakDays).toContain('2026-08-18');
  });

  it('End break confirms, ends the break as of today and hides the card', async () => {
    vi.mocked(endBreakToday).mockResolvedValue({ data: { ...activeBreak, end_date: '2026-08-17' }, error: null } as never);
    render(<ToastProvider><HomeDashboard {...props} activeBreak={activeBreak} /></ToastProvider>);
    fireEvent.click(within(card()).getByRole('button', { name: 'End break' }));
    const dialog = await screen.findByRole('dialog');
    expect(endBreakToday).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'End break' }));
    // The server decides "today" from the profile time zone (M2).
    await waitFor(() => expect(endBreakToday).toHaveBeenCalledWith('b1'));
    expect(vi.mocked(endBreakToday).mock.calls[0]).toHaveLength(1);
    expect(await screen.findByText('Break ended. Welcome back.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/On break until/)).toBeNull());
  });

  it('moves focus to the habits heading after ending the break (M6)', async () => {
    vi.mocked(endBreakToday).mockResolvedValue({ data: { ...activeBreak, end_date: '2026-08-17' }, error: null } as never);
    render(<ToastProvider><HomeDashboard {...props} activeBreak={activeBreak} /></ToastProvider>);
    fireEvent.click(within(card()).getByRole('button', { name: 'End break' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'End break' }));
    await waitFor(() => expect(screen.queryByText(/On break until/)).toBeNull());
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Today’s habits'));
    expect(document.activeElement?.tagName).toBe('H2');
  });

  it('keeps the card and shows the error when ending fails', async () => {
    vi.mocked(endBreakToday).mockResolvedValue({ data: null, error: new Error('This break is not active today.') } as never);
    render(<ToastProvider><HomeDashboard {...props} activeBreak={activeBreak} /></ToastProvider>);
    fireEvent.click(within(card()).getByRole('button', { name: 'End break' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'End break' }));
    expect(await screen.findByText('This break is not active today.')).toBeInTheDocument();
    expect(card()).toBeInTheDocument();
  });
});
