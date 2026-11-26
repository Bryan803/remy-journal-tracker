import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlannerSchedule } from '@/components/planner/PlannerSchedule';
import type { PlannerOccurrence } from '@/types/planner';

const dates = ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30'];
const occurrence: PlannerOccurrence = { id: 'event:1', occurrenceKey: 'event:1:2026-08-25', kind: 'event', sourceId: '1', title: 'Deep work', dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false, startTime: '08:00', durationMinutes: 60, colorToken: 'sage', calendarId: 'calendar', reminderOffsets: [], hasConflict: true, lane: 0, laneCount: 2 };

describe('PlannerSchedule', () => {
  it('renders all seven equal day headings and a non-color conflict label', () => {
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[occurrence]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: /Mon|Tue|Wed|Thu|Fri|Sat|Sun/ })).toHaveLength(7);
    expect(screen.getByRole('button', { name: /Deep work.*conflicts with another item/ })).toHaveTextContent('Conflict');
  });

  it('provides a keyboard form alternative from every timeline', () => {
    const onCreate = vi.fn();
    render(<PlannerSchedule dates={dates} selectedDate={dates[0]} todayKey={dates[1]} orientation="horizontal" occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
    fireEvent.keyDown(screen.getByLabelText(/Timeline for Monday 24 August/), { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledWith('2026-08-24', '06:00', 60);
  });

  it('keeps selected-day all-day items available in the phone lane', () => {
    const allDay: PlannerOccurrence = { ...occurrence, id: 'event:2', occurrenceKey: 'event:2:2026-08-24', sourceId: '2', title: 'Conference', dateKey: dates[0], endDateKey: dates[2], isAllDay: true, startTime: null, durationMinutes: null, hasConflict: false, laneCount: 1 };
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[allDay]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const phoneLane = screen.getByLabelText(/All-day events for 25 August/);
    expect(within(phoneLane).getByRole('button', { name: /Conference/ })).toBeInTheDocument();
  });

  it('lays out today like every other day heading, marked only with is-today', () => {
    render(<PlannerSchedule dates={dates} selectedDate={dates[0]} todayKey={dates[1]} orientation="vertical" occurrences={[]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const headings = screen.getAllByRole('button', { name: /Mon|Tue|Wed|Thu|Fri|Sat|Sun/ });
    const today = headings.find((heading) => heading.className.includes('is-today'))!;
    const other = headings.find((heading) => !heading.className.includes('is-today'))!;
    expect(today).toBeTruthy();
    // Same internal structure as a non-today heading: a weekday <span> and a day-number <strong>.
    expect(today.querySelector('span')?.tagName).toBe(other.querySelector('span')?.tagName);
    expect(today.querySelector('strong')?.tagName).toBe('STRONG');
    expect(today.querySelector('strong')).toHaveTextContent('25');
  });

  it('hides the meta line on short (< 30 min) blocks, keeping the time in the label', () => {
    const short: PlannerOccurrence = { ...occurrence, id: 'event:short', occurrenceKey: 'event:short:2026-08-25', title: 'Clock-In Kerja', durationMinutes: 15, hasConflict: false, provider: undefined, providerLabel: undefined };
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[short]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const block = screen.getByRole('button', { name: /Clock-In Kerja, 2026-08-25 at 08:00/ });
    expect(block).toHaveTextContent('Clock-In Kerja');
    // No visible meta text such as the raw start time in a separate line.
    expect(block.querySelector('.planner-occurrence-meta')).toBeNull();
  });

  it('renders a single day column in day view and clamps all-day items to that day', () => {
    const dayOnly = [dates[1]];
    const allDay: PlannerOccurrence = { ...occurrence, id: 'event:3', occurrenceKey: 'event:3:2026-08-25', sourceId: '3', title: 'All-hands', dateKey: dates[1], endDateKey: dates[3], isAllDay: true, startTime: null, durationMinutes: null, hasConflict: false, laneCount: 1 };
    const { container } = render(<PlannerSchedule dates={dayOnly} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[allDay]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    // Exactly one day heading in day view.
    expect(screen.getAllByRole('button', { name: /Mon|Tue|Wed|Thu|Fri|Sat|Sun/ })).toHaveLength(1);
    // The schedule root advertises a single day and sets --planner-days to 1.
    const root = container.querySelector('.planner-schedule') as HTMLElement;
    expect(root.getAttribute('aria-label')).toMatch(/Day schedule/);
    expect(root.style.getPropertyValue('--planner-days')).toBe('1');
    // A multi-day all-day item still resolves onto the single visible day (spanning column 1).
    expect(screen.getAllByRole('button', { name: /All-hands/ }).length).toBeGreaterThan(0);
  });

  it('marks editable blocks as draggable to reschedule but excludes read-only items', () => {
    const habitBlock: PlannerOccurrence = { ...occurrence, id: 'habit:1', occurrenceKey: 'habit:1:2026-08-25', kind: 'habit', sourceId: '1', title: 'Clock-In Kerja', hasConflict: false };
    const external: PlannerOccurrence = { ...occurrence, id: 'external:9', occurrenceKey: 'external:9', kind: 'external', sourceId: 'ext', title: 'Outlook block', isReadOnly: true, provider: 'microsoft', providerLabel: 'Microsoft Outlook', hasConflict: false, href: 'https://outlook.office.com/x' };
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[habitBlock, external]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} onReschedule={vi.fn()} />);
    // The editable habit block advertises drag-to-reschedule; the read-only external block does not.
    expect(screen.getByRole('button', { name: /Clock-In Kerja.*drag to reschedule/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Outlook block.*drag to reschedule/ })).toBeNull();
  });

  it('announces external items as read only without relying on dashed styling', () => {
    const external: PlannerOccurrence = { ...occurrence, id: 'external:1', occurrenceKey: 'external:1', sourceId: 'external', title: 'Outlook review', kind: 'external', provider: 'microsoft', providerLabel: 'Microsoft Outlook', isReadOnly: true, href: 'https://outlook.office.com/calendar/item' };
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[external]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Outlook review.*Microsoft Outlook, read only/ })).toBeInTheDocument();
  });

  it('renders the block control inside habit and task blocks only, and presses and keys on it reach neither the block nor the timeline', () => {
    const onOpen = vi.fn();
    const onCreate = vi.fn();
    const taskBlock: PlannerOccurrence = { ...occurrence, id: 'task:1', occurrenceKey: 'task:1:2026-08-25', kind: 'task', sourceId: 't', title: 'Write report', hasConflict: false };
    const habitBlock: PlannerOccurrence = { ...taskBlock, id: 'habit:1', occurrenceKey: 'habit:1:2026-08-25', kind: 'habit', sourceId: 'h', title: 'Read', startTime: '10:00' };
    const event: PlannerOccurrence = { ...taskBlock, id: 'event:9', occurrenceKey: 'event:9:2026-08-25', kind: 'event', sourceId: 'e', title: 'Standup', startTime: '12:00' };
    // The stub control does no event handling of its own: the card's wrapper must keep its events in.
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[taskBlock, habitBlock, event]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={onOpen} onReschedule={vi.fn()}
      renderBlockControl={(item) => <button type="button">{`Mark ${item.title}`}</button>} />);
    expect(screen.getByRole('button', { name: 'Mark Write report' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark Read' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Standup' })).toBeNull();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Mark Write report' }));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Mark Write report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Write report' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Mark Write report' }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Mark Write report' }), { key: ' ' });
    expect(onOpen).not.toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });
});
