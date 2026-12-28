import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HomeDashboard } from '@/components/home/HomeDashboard';
import type { CalendarRangeData } from '@/lib/calendar-range';
import type { DayTask } from '@/types/database';

const TODAY = '2026-08-18';
const OTHER_DAY = '2026-08-20';

vi.mock('@/components/calendar', () => ({
  HabitCalendar: ({ onDateSelect, initialRangeData }: { onDateSelect: (date: string, range: CalendarRangeData) => void; initialRangeData: CalendarRangeData }) => {
    const [view, setView] = useState('month');
    return (
      <div data-testid="calendar" data-view={view}>
        <button type="button" onClick={() => setView('week')}>Week view</button>
        <button type="button" onClick={() => onDateSelect('2026-08-20', initialRangeData)}>Select other day</button>
      </div>
    );
  },
}));
vi.mock('@/components/habits', () => ({ TodayHabitList: () => <div /> }));
vi.mock('@/components/home/HomeTasksCard', () => ({ HomeTasksCard: () => <div /> }));
vi.mock('@/components/day-tasks', () => ({
  DayTaskList: ({ heading = 'Day tasks', initialTasks, date, onTasksChange }: { heading?: string; initialTasks: DayTask[]; date: string; onTasksChange?: (tasks: DayTask[]) => void }) => (
    <div data-testid={heading === 'Day tasks' ? 'day-tasks' : 'carryover'} data-count={initialTasks.length}>
      {heading === 'Day tasks' && <button type="button" onClick={() => onTasksChange?.([...initialTasks, task('added', date)])}>Add task</button>}
    </div>
  ),
}));

function task(id: string, taskDate: string, done = false): DayTask {
  return { id, user_id: 'u', name: id, task_date: taskDate, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: done ? `${taskDate}T00:00:00Z` : null, completed_at: done ? `${taskDate}T00:00:00Z` : null, source_task_id: null, created_at: '', updated_at: '' } as DayTask;
}

function range(signals: CalendarRangeData['signalsByDate'] = {}): CalendarRangeData {
  return { startDateKey: '2026-08-01', endDateKey: '2026-08-31', timeZone: 'UTC', failureThreshold: 65, habits: [], completions: [], signalsByDate: signals };
}

function home(dayTasks: DayTask[], calendarRange = range()) {
  const view = render(<HomeDashboard userId="u" habits={[]} initialCompletions={[]} initialCalendarRange={calendarRange} hasJournalEntry={false} reminders={[]} dayTasks={dayTasks} dateKey={TODAY} todayKey={TODAY} timeZone="UTC" />);
  const stacked = view.container.querySelector<HTMLElement>('[data-home-layout="stacked"]')!;
  const xlRight = view.container.querySelector<HTMLElement>('[data-home-layout="wide"]')!.children[1] as HTMLElement;
  return { ...view, layouts: { stacked, xlRight } };
}

/** The day column's cards in DOM order within one layout. */
function order(layout: HTMLElement) {
  return Array.from(layout.querySelectorAll<HTMLElement>('[data-testid="day-tasks"], [data-testid="carryover"], [data-testid="calendar"]'))
    .map((node) => node.dataset.testid);
}

const carriedRange = () => range({ [TODAY]: { carryoverTasks: [task('old', '2026-08-15')] } } as never);

describe('HomeDashboard Day tasks placement', () => {
  for (const layout of ['stacked', 'xlRight'] as const) {
    describe(layout, () => {
      it('keeps Day tasks first when the selected day has tasks', () => {
        const { layouts } = home([task('t1', TODAY)], carriedRange());
        expect(order(layouts[layout])).toEqual(['day-tasks', 'carryover', 'calendar']);
      });

      it('moves an empty Day tasks card below earlier days and the calendar', () => {
        const { layouts } = home([], carriedRange());
        expect(order(layouts[layout])).toEqual(['carryover', 'calendar', 'day-tasks']);
      });

      it('leads with the calendar when the day is empty and nothing carried over', () => {
        const { layouts } = home([]);
        expect(order(layouts[layout])).toEqual(['calendar', 'day-tasks']);
        expect(within(layouts[layout]).queryByTestId('carryover')).toBeNull();
      });

      it('keeps an all-done day at the top', () => {
        const { layouts } = home([task('t1', TODAY, true)]);
        expect(within(layouts[layout]).getByRole('button', { name: /All 1 done/ })).toBeInTheDocument();
        const collapsed = within(layouts[layout]).getByRole('button', { name: /All 1 done/ });
        const calendar = within(layouts[layout]).getByTestId('calendar');
        expect(collapsed.compareDocumentPosition(calendar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });

      it('keeps the same calendar instance and its state when the order flips', () => {
        const { layouts } = home([]);
        const scope = within(layouts[layout]);
        const calendar = scope.getByTestId('calendar');
        fireEvent.click(scope.getByRole('button', { name: 'Week view' }));
        fireEvent.click(scope.getByRole('button', { name: 'Add task' }));
        expect(order(layouts[layout])).toEqual(['day-tasks', 'calendar']);
        expect(scope.getByTestId('calendar')).toBe(calendar);
        expect(calendar).toHaveAttribute('data-view', 'week');
      });
    });
  }

  it('follows the selected date, not only today', () => {
    const calendarRange = range({ [OTHER_DAY]: { assignedTasks: [task('later', OTHER_DAY)] } } as never);
    const { layouts } = home([], calendarRange);
    expect(order(layouts.stacked)).toEqual(['calendar', 'day-tasks']);
    fireEvent.click(within(layouts.stacked).getByRole('button', { name: 'Select other day' }));
    expect(order(layouts.stacked)).toEqual(['day-tasks', 'calendar']);
    expect(order(layouts.xlRight)).toEqual(['day-tasks', 'calendar']);
    expect(screen.getAllByTestId('day-tasks')[0]).toHaveAttribute('data-count', '1');
  });
});
