import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { HabitTray } from '@/components/planner/HabitTray';
import { BlockEditor } from '@/components/planner/BlockEditor';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerWeekData, PlannerOccurrence } from '@/types/planner';
const actions = vi.hoisted(() => ({ createPlannerBlock: vi.fn(async () => ({ error: null })), updatePlannerBlock: vi.fn(async () => ({ error: null })), deletePlannerBlock: vi.fn(async () => ({ error: null })), setPlannerBlockException: vi.fn(async () => ({ error: null })) }));
vi.mock('@/actions/planner', () => actions);
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const habit = { id: 'h', name: 'Read', created_at: '2026-01-01T00:00:00Z', schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } } as Habit;
const base = { state: { sourceType: 'habit' as const, sourceId: 'h', title: 'Read' }, habit, timeZone: 'UTC', selectedDate: '2026-12-28', todayKey: '2026-12-28', occurrences: [], onClose: vi.fn(), onSaved: vi.fn() };
describe('habit planning', () => {
 it('groups, searches, marks planned, and plans and drags other habits', () => {
 const plan = vi.fn(); const drag = vi.fn();
 render(<HabitTray data={{ dueHabits: [{ ...habit, isDue: true }, { ...habit, id: 'other', name: 'Walk', isDue: false, isPlanned: true }], selectedDateKey: base.selectedDate, timeZone: 'UTC' } as PlannerWeekData} todayKey={base.todayKey} onSchedule={plan} onDragItem={drag} />);
 expect(within(screen.getByRole('region', { name: 'Due today' })).getByText('Read')).toBeTruthy();
 const all = screen.getByRole('region', { name: 'All habits' });
 expect(within(all).getByText('Planned')).toBeTruthy();
 fireEvent.click(within(all).getByRole('button', { name: 'Plan' }));
 expect(plan).toHaveBeenCalledWith('other', 'Walk', undefined);
 fireEvent.dragStart(within(all).getByText('Walk').closest('[draggable]')!);
 expect(drag).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'other' }));
 fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'walk' } });
 expect(screen.queryByText('Read')).toBeNull();
 fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } });
 expect(screen.getByText('No habits match your search.')).toBeTruthy();
 });
 it('does not mark a habit planned only on other dates as planned today', () => {
 render(<HabitTray data={{ dueHabits: [{ ...habit, isDue: false, isPlanned: false, isPlannedOnDate: true, isPlannedThisWeek: true }], selectedDateKey: base.selectedDate, timeZone: 'UTC' } as PlannerWeekData} todayKey={base.todayKey} onSchedule={vi.fn()} />);
 expect(screen.queryByText('Planned')).toBeNull();
 });
 it('suppresses habit draft clashes on the chosen break date', () => {
 const event = { kind: 'event', occurrenceKey: 'event:e', title: 'Meeting', dateKey: base.selectedDate, startTime: '09:00', durationMinutes: 30 } as PlannerOccurrence;
 render(<BlockEditor {...base} breakDays={[base.selectedDate]} occurrences={[event]} />);
 expect(screen.queryByText(/Clashes with/)).toBeNull();
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-29' } });
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: base.selectedDate } });
 expect(screen.queryByText(/Clashes with/)).toBeNull();
 });
 it('updates defaults with date until explicitly chosen and names first repeat day', () => {
 render(<BlockEditor {...base} />);
 expect(screen.getByRole('radio', { name: "Every day it's due" })).toBeChecked();
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-29' } });
 expect(screen.getByRole('radio', { name: 'Just this day' })).toBeChecked();
 fireEvent.click(screen.getByRole('radio', { name: "Every day it's due" }));
 expect(screen.getByText(/First shows on/)).toHaveTextContent('30 Dec');
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-31' } });
 expect(screen.getByRole('radio', { name: "Every day it's due" })).toBeChecked();
 });
 it('hides weekly preferences for a one-off', () => {
 render(<BlockEditor {...base} habit={{ ...habit, schedule_type: 'times_per_week', schedule_config: { times: 2 } }} state={{ ...base.state, weeklyQuota: 2 }} />);
 expect(screen.getByText('Choose 2 preferred weekdays')).toBeTruthy();
 fireEvent.click(screen.getByRole('radio', { name: 'Just this day' }));
 expect(screen.queryByText('Choose 2 preferred weekdays')).toBeNull();
 });
 it('saves all-day with normalized time and mode reminders', async () => {
 render(<BlockEditor {...base} />);
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 expect(screen.queryByLabelText('Start time')).toBeNull();
 expect(screen.queryByLabelText('Duration (minutes)')).toBeNull();
 fireEvent.click(screen.getByRole('button', { name: 'Add on the day reminder' }));
 fireEvent.click(screen.getByRole('button', { name: 'Add to planner' }));
 await waitFor(() => expect(actions.createPlannerBlock).toHaveBeenCalledWith(expect.objectContaining({ isAllDay: true, startTime: '00:00', durationMinutes: 1440, reminderOffsets: [-540] })));
 });
 it('names the first preferred repeat weekday', () => {
 render(<BlockEditor {...base} habit={{ ...habit, schedule_type: 'times_per_week', schedule_config: { times: 1 } }} state={{ ...base.state, weeklyQuota: 1 }} />);
 fireEvent.click(screen.getByRole('checkbox', { name: 'Wednesday' }));
 expect(screen.getByText(/First shows on/)).toHaveTextContent('30 Dec');
 });
 it('shows creation-date and server errors in the form', async () => {
 render(<BlockEditor {...base} />);
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2025-12-31' } });
 fireEvent.click(screen.getByRole('button', { name: 'Add to planner' }));
 expect(screen.getByRole('alert')).toHaveTextContent('on or after this habit was created');
 expect(actions.createPlannerBlock).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText('Date'), { target: { value: base.selectedDate } });
 actions.createPlannerBlock.mockResolvedValueOnce({ error: 'Unable to save this block.' } as never);
 fireEvent.click(screen.getByRole('button', { name: 'Add to planner' }));
 await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unable to save this block.'));
 });
 const block = { id: 'b', source_type: 'habit', habit_id: 'h', start_date: '2026-12-28', start_time: '09:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_one_off: true, is_all_day: false } as unknown as PlannerBlock;
 const occurrence = { sourceId: 'b', occurrenceKey: 'habit:b:2026-12-28', dateKey: '2026-12-28', durationMinutes: 30 } as PlannerOccurrence;
 it('edits and deletes one-offs directly without scope', async () => {
 render(<BlockEditor {...base} block={block} occurrence={occurrence} />);
 expect(screen.queryByText('Apply changes to')).toBeNull();
 fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalled());
 await waitFor(() => expect(screen.getByRole('button', { name: 'Remove from planner' })).not.toBeDisabled());
 fireEvent.click(screen.getByRole('button', { name: 'Remove from planner' }));
 await waitFor(() => expect(actions.deletePlannerBlock).toHaveBeenCalledWith('b'));
 expect(actions.setPlannerBlockException).not.toHaveBeenCalled();
 });
 it('blocks all-day switching for this time and permits it for the series', () => {
 render(<BlockEditor {...base} block={{ ...block, is_one_off: false, is_all_day: true }} occurrence={occurrence} />);
 expect(screen.getByRole('switch', { name: 'All day' })).toBeDisabled();
 expect(screen.getByLabelText('Date')).not.toBeDisabled();
 fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
 expect(screen.getByRole('switch', { name: 'All day' })).not.toBeDisabled();
 });
 it('starts saved all-day blocks with a short morning timed slot', () => {
 render(<BlockEditor {...base} block={{ ...block, is_all_day: true, duration_minutes: 1440 }} occurrence={{ ...occurrence, isAllDay: true, durationMinutes: 1440 }} state={{ ...base.state, initialTime: '00:00' }} />);
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 expect(screen.getByLabelText('Start time')).toHaveValue('09:00');
 expect(screen.getByLabelText('Duration (minutes)')).toHaveValue(30);
 });
 it('explains replacing a repeating plan with one day', () => {
 render(<BlockEditor {...base} block={{ ...block, is_one_off: false }} occurrence={occurrence} />);
 expect(screen.queryByText('Replaces the repeating plan. Only this day stays.')).toBeNull();
 fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
 fireEvent.click(screen.getByRole('radio', { name: 'Just this day' }));
 expect(screen.getByText('Replaces the repeating plan. Only this day stays.')).toBeTruthy();
 });
 const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 it('sends timed times and reminders after leaving all-day, and keeps each mode its own reminders', async () => {
 render(<BlockEditor {...base} block={{ ...block, is_all_day: true, start_time: '00:00', duration_minutes: 1440, reminder_offsets: [-540] }} occurrence={{ ...occurrence, isAllDay: true, durationMinutes: null }} />);
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 expect(screen.getByRole('status')).toHaveTextContent('Reminders changed');
 fireEvent.click(screen.getByRole('checkbox', { name: '10 min' }));
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 expect(screen.getByRole('button', { name: 'Remove On the day, 09:00' })).toBeInTheDocument();
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 save();
 await waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('b', expect.objectContaining({ isAllDay: false, startTime: '09:00', durationMinutes: 30, reminderOffsets: [10] })));
 });
 it('turns a one-off into a repeat', async () => {
 render(<BlockEditor {...base} block={block} occurrence={occurrence} />);
 fireEvent.click(screen.getByRole('radio', { name: "Every day it's due" }));
 save();
 await waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('b', expect.objectContaining({ isOneOff: false, startDate: '2026-12-28' })));
 });
 it('turns a repeat into a one-off on the opened day, not the series start', async () => {
 render(<BlockEditor {...base} selectedDate="2027-01-04" state={{ ...base.state, initialDate: '2027-01-04' }} block={{ ...block, is_one_off: false, quota_weekdays: [1] }} occurrence={{ ...occurrence, dateKey: '2027-01-04' }} />);
 fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
 fireEvent.click(screen.getByRole('radio', { name: 'Just this day' }));
 save();
 await waitFor(() => expect(actions.updatePlannerBlock).toHaveBeenCalledWith('b', expect.objectContaining({ isOneOff: true, startDate: '2027-01-04', quotaWeekdays: [] })));
 });
 it('drops series-only choices when going back to This time only', async () => {
 render(<BlockEditor {...base} block={{ ...block, is_one_off: false }} occurrence={occurrence} />);
 fireEvent.click(screen.getByRole('radio', { name: 'All future times' }));
 fireEvent.click(screen.getByRole('switch', { name: 'All day' }));
 fireEvent.click(screen.getByRole('radio', { name: 'Just this day' }));
 fireEvent.click(screen.getByRole('radio', { name: 'This time only' }));
 expect(screen.getByRole('switch', { name: 'All day' })).not.toBeChecked();
 save();
 await waitFor(() => expect(actions.setPlannerBlockException).toHaveBeenCalledWith('b', '2026-12-28', { movedDate: null, startTime: '09:00', durationMinutes: 30 }));
 expect(actions.updatePlannerBlock).not.toHaveBeenCalled();
 });
});
