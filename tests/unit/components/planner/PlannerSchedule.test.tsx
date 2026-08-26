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

  it('announces external items as read only without relying on dashed styling', () => {
    const external: PlannerOccurrence = { ...occurrence, id: 'external:1', occurrenceKey: 'external:1', sourceId: 'external', title: 'Outlook review', kind: 'external', provider: 'microsoft', providerLabel: 'Microsoft Outlook', isReadOnly: true, href: 'https://outlook.office.com/calendar/item' };
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[external]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Outlook review.*Microsoft Outlook, read only/ })).toBeInTheDocument();
  });
});
