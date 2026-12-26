import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlannerWorkspace } from '@/components/planner/PlannerWorkspace';
import type { PlannerDayLog, PlannerLogTemplate, PlannerWeekData } from '@/types/planner';

type LogResult = { data: PlannerDayLog | null; error: string | null };
const actions = vi.hoisted(() => ({
  savePlannerDayLog: vi.fn<(dateKey: string, values: Record<string, unknown>, isPrivate: boolean) => Promise<LogResult>>(),
  startPlannerDayLog: vi.fn<(...args: unknown[]) => Promise<LogResult>>(),
  switchPlannerDayLogTemplate: vi.fn<(...args: unknown[]) => Promise<LogResult>>(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/planner',
  useSearchParams: () => new URLSearchParams('orientation=vertical&view=day'),
}));
vi.mock('@/actions/planner', () => ({
  ...actions, autoResolvePlannerConflicts: vi.fn(), createPlannerBlock: vi.fn(), createPlannerCalendar: vi.fn(), createPlannerEvent: vi.fn(),
  deletePlannerBlock: vi.fn(), deletePlannerCalendar: vi.fn(), deletePlannerEvent: vi.fn(), loadPlannerDayOccurrences: vi.fn(), restorePlannerBlockException: vi.fn(),
  setPlannerBlockException: vi.fn(), setPlannerCalendarVisibility: vi.fn(), updatePlannerCalendar: vi.fn(), updatePlannerEvent: vi.fn(), updatePlannerBlock: vi.fn(),
}));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ setDayTaskCompleted: vi.fn(), updateDayTaskProgress: vi.fn(), completeDayTaskAtTime: vi.fn() }));

const DAY = '2026-08-24';
const template = (id: string, name: string): PlannerLogTemplate => ({ id, user_id: 'user', name, fields: [], created_at: '', updated_at: '' });
let logId = '';
let logCount = 0;
const at = (second: number) => `2026-08-24T10:00:0${second}+00:00`;
const log = (answer: string, second: number, extra: Partial<PlannerDayLog> = {}): PlannerDayLog => ({
  id: logId, user_id: 'user', log_date: DAY, template_id: 't1', template_name: 'Reflection', template_snapshot: [{ id: 'answer', label: 'Answer', type: 'short_text' }],
  values: { answer }, is_private: false, created_at: at(0), updated_at: at(second), ...extra,
});
const week = (dayLog: PlannerDayLog | null, extra: Partial<PlannerWeekData> = {}): PlannerWeekData => ({
  startDateKey: DAY, endDateKey: '2026-08-30', selectedDateKey: DAY, timeZone: 'UTC', calendars: [], externalConnections: [], externalCalendars: [], events: [], eventExceptions: [],
  blocks: [], blockExceptions: [], occurrences: [], openTasks: [], dueHabits: [], blockHabits: [], noteReminders: [], journalExists: false,
  dayLog, dayLogTemplate: null, logTemplates: [template('t1', 'Reflection'), template('t2', 'Work')], privateLogNotice: false, habitCompletions: {}, ...extra,
});
const workspace = (data: PlannerWeekData) => <PlannerWorkspace initialData={data} reminderCues={[]} todayKey={DAY} initialOrientation="vertical" initialView="day" />;
const openLog = () => fireEvent.click(screen.getByRole('button', { name: /daily log$/ }));
const closeLog = () => fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
const answer = () => screen.getByLabelText('Answer');
const type = (value: string) => fireEvent.change(answer(), { target: { value } });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Saves stay open until settled by hand, in the order they were sent. */
const holdSaves = () => {
  const open: Array<(result: LogResult) => void> = [];
  actions.savePlannerDayLog.mockImplementation(() => new Promise((resolve) => { open.push(resolve); }));
  return async (result: LogResult) => { await act(async () => { open.shift()!(result); }); };
};
const sentAnswers = () => actions.savePlannerDayLog.mock.calls.map(([, values]) => values.answer);

beforeEach(() => {
  logCount += 1;
  logId = `log-${logCount}`;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-08-24T10:00:00.000Z'));
  actions.savePlannerDayLog.mockReset().mockImplementation(async (_date, values, isPrivate) => ({ data: log(String(values.answer), 5, { is_private: isPrivate }), error: null }));
  actions.startPlannerDayLog.mockReset();
  actions.switchPlannerDayLogTemplate.mockReset();
});
// Unmounting saves what a test left unsaved, so it has to happen while the mocks still answer.
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('daily log autosave', () => {
  it('keeps typing newer than the save whose refresh arrives, and saves it after that one', async () => {
    const settle = holdSaves();
    const view = render(workspace(week(log('old', 1))));
    openLog();
    type('A');
    await pass(650);
    type('AB');
    await pass(650);
    // One request at a time.
    expect(sentAnswers()).toEqual(['A']);
    view.rerender(workspace(week(log('A', 2))));
    expect(answer()).toHaveValue('AB');
    await settle({ data: log('A', 2), error: null });
    expect(answer()).toHaveValue('AB');
    expect(sentAnswers()).toEqual(['A', 'AB']);
    await settle({ data: log('AB', 3), error: null });
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('keeps a privacy change through a refresh', () => {
    const view = render(workspace(week(log('old', 1))));
    openLog();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private' }));
    view.rerender(workspace(week(log('old', 2))));
    expect(screen.getByRole('checkbox', { name: 'Private' })).toBeChecked();
  });

  it('shows a newer server copy when nothing is unsaved', async () => {
    const view = render(workspace(week(log('old', 1))));
    openLog();
    type('mine');
    await pass(650);
    view.rerender(workspace(week(log('from another device', 9))));
    expect(answer()).toHaveValue('from another device');
  });

  it('saves a pending edit when the panel closes', async () => {
    render(workspace(week(log('old', 1))));
    openLog();
    type('new');
    closeLog();
    await pass(0);
    expect(actions.savePlannerDayLog).toHaveBeenCalledExactlyOnceWith(DAY, { answer: 'new' }, false);
    openLog();
    expect(answer()).toHaveValue('new');
  });

  it('saves a pending edit under its own day when the day changes', async () => {
    const view = render(workspace(week(log('old', 1))));
    openLog();
    type('new');
    view.rerender(workspace(week(null, { selectedDateKey: '2026-08-25' })));
    await pass(0);
    expect(actions.savePlannerDayLog).toHaveBeenCalledExactlyOnceWith(DAY, { answer: 'new' }, false);
  });

  it('saves a pending edit when the page is hidden', async () => {
    render(workspace(week(log('old', 1))));
    openLog();
    type('new');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await pass(0);
    expect(sentAnswers()).toEqual(['new']);
  });

  it('shows a rejected save, keeps the text and saves it on retry', async () => {
    actions.savePlannerDayLog.mockRejectedValueOnce(new Error('fetch failed'));
    render(workspace(week(log('old', 1))));
    openLog();
    type('new');
    await pass(650);
    expect(screen.getByText('Save error: Check your connection and try again.')).toBeInTheDocument();
    expect(answer()).toHaveValue('new');
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await pass(0);
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(sentAnswers()).toEqual(['new', 'new']);
  });

  it('says so when the save on closing fails, and reopening still has the text', async () => {
    actions.savePlannerDayLog.mockResolvedValueOnce({ data: null, error: 'Something went wrong.' });
    render(workspace(week(log('old', 1))));
    openLog();
    type('new');
    closeLog();
    await pass(0);
    expect(screen.getByText('Couldn’t save the daily log. Something went wrong.')).toBeInTheDocument();
    openLog();
    expect(answer()).toHaveValue('new');
    closeLog();
    await pass(0);
    expect(sentAnswers()).toEqual(['new', 'new']);
  });

  it('hides a log made private while Private is locked once it is saved', async () => {
    const view = render(workspace(week(log('old', 1), { privateLogNotice: true })));
    openLog();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Private' }));
    await pass(650);
    view.rerender(workspace(week(null, { privateLogNotice: true })));
    expect(screen.queryByLabelText('Answer')).toBeNull();
  });

  it('switching templates drops the old values for good', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    actions.switchPlannerDayLogTemplate.mockResolvedValue({ data: log('', 7, { template_id: 't2', template_name: 'Work', values: {} }), error: null });
    render(workspace(week(log('old', 1))));
    openLog();
    type('typed before');
    fireEvent.click(screen.getByRole('combobox', { name: /Switch template/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Work' }));
    await pass(2000);
    expect(answer()).toHaveValue('');
    expect(sentAnswers()).toEqual(['typed before']);
    expect(actions.savePlannerDayLog.mock.invocationCallOrder[0]).toBeLessThan(actions.switchPlannerDayLogTemplate.mock.invocationCallOrder[0]);
  });
});
