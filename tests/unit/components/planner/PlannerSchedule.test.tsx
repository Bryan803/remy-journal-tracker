import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { PlannerSchedule } from '@/components/planner/PlannerSchedule';
import type { PlannerOccurrence } from '@/types/planner';

const dates = ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30'];
const occurrence: PlannerOccurrence = { id: 'event:1', occurrenceKey: 'event:1:2026-08-25', kind: 'event', sourceId: '1', title: 'Deep work', dateKey: '2026-08-25', endDateKey: '2026-08-25', isAllDay: false, startTime: '08:00', durationMinutes: 60, colorToken: 'sage', calendarId: 'calendar', reminderOffsets: [], hasConflict: true };

/** jsdom has no PointerEvent, so fireEvent would drop clientX/Y; a MouseEvent-based stand-in keeps the coordinates for one test. */
function usePointerEvents() {
  const win = window as unknown as { PointerEvent?: typeof MouseEvent };
  const original = win.PointerEvent;
  win.PointerEvent = class extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; }
  };
  onTestFinished(() => { win.PointerEvent = original; });
}

describe('PlannerSchedule', () => {
  it('opens a card after an unfinished grid press without creating', () => {
    usePointerEvents();
    const onCreate = vi.fn();
    const onOpen = vi.fn();
    render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[occurrence]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={onOpen} onReschedule={vi.fn()} />);
    const grid = screen.getByRole('gridcell');
    const card = screen.getByRole('button', { name: /^Deep work,/ });
    grid.setPointerCapture = vi.fn();
    card.setPointerCapture = vi.fn();
    fireEvent.pointerDown(grid, { pointerId: 1, clientY: 100 });
    fireEvent.pointerDown(card, { pointerId: 2, clientY: 512 });
    fireEvent.pointerUp(card, { pointerId: 2, clientY: 512 });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(occurrence);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('ignores another finger and creates once from the original tap', () => {
    usePointerEvents();
    const onCreate = vi.fn();
    render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
    const grid = screen.getByRole('gridcell');
    grid.setPointerCapture = vi.fn();
    fireEvent.pointerDown(grid, { pointerId: 1, clientY: 512 });
    fireEvent.pointerDown(grid, { pointerId: 2, clientY: 100 });
    fireEvent.pointerUp(grid, { pointerId: 2, clientY: 100 });
    expect(onCreate).not.toHaveBeenCalled();
    fireEvent.pointerUp(grid, { pointerId: 1, clientY: 512 });
    expect(onCreate).toHaveBeenCalledExactlyOnceWith(dates[1], '08:00', 60);
  });

  it('never creates from a press interrupted by scrolling', () => {
    usePointerEvents();
    const onCreate = vi.fn();
    const { container } = render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
    const grid = screen.getByRole('gridcell');
    grid.setPointerCapture = vi.fn();
    fireEvent.pointerDown(grid, { pointerId: 1, clientY: 100 });
    fireEvent.scroll(container.querySelector('.planner-scroll')!);
    fireEvent.pointerUp(grid, { pointerId: 1, clientY: 100 });
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('places the Now line by the profile time zone, not the device clock', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-25T07:30:00.000Z'));
    onTestFinished(() => { vi.useRealTimers(); });
    const { container } = render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={60} timeZone="America/New_York" occurrences={[]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    // 07:30 UTC is 03:30 in New York (UTC−4 in August): 3.5 hours down a 60 px-per-hour grid.
    expect(container.querySelector<HTMLElement>('.planner-now-line')?.style.top).toBe('210px');
    // The day opens scrolled to an hour before now.
    expect(container.querySelector<HTMLElement>('.planner-scroll')?.scrollTop).toBe(2 * 60);
  });

  it('renders all seven equal day headings and a non-color conflict label', () => {
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[occurrence]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: /Mon|Tue|Wed|Thu|Fri|Sat|Sun/ })).toHaveLength(7);
    expect(screen.getByRole('button', { name: /Deep work.*conflicts with another item/ })).toHaveTextContent('Conflict');
  });

  it('shows the start time as HH:MM without seconds in the meta line and label', () => {
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[{ ...occurrence, startTime: '08:00:00' }]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const block = screen.getByRole('button', { name: /^Deep work, 2026-08-25 at 08:00,/ });
    expect(block.querySelector('.planner-occurrence-meta')).toHaveTextContent(/^08:00 · Conflict$/);
    expect(block).not.toHaveAccessibleName(/08:00:00/);
  });

  it('provides a keyboard form alternative from every timeline', () => {
    const onCreate = vi.fn();
    render(<PlannerSchedule dates={dates} selectedDate={dates[0]} todayKey={dates[1]} orientation="horizontal" occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
    fireEvent.keyDown(screen.getByLabelText(/Timeline for Monday 24 August/), { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledWith('2026-08-24', '06:00', 60);
  });

  it('keeps selected-day all-day items available in the phone lane', () => {
    const allDay: PlannerOccurrence = { ...occurrence, id: 'event:2', occurrenceKey: 'event:2:2026-08-24', sourceId: '2', title: 'Conference', dateKey: dates[0], endDateKey: dates[2], isAllDay: true, startTime: null, durationMinutes: null, hasConflict: false };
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
    const allDay: PlannerOccurrence = { ...occurrence, id: 'event:3', occurrenceKey: 'event:3:2026-08-25', sourceId: '3', title: 'All-hands', dateKey: dates[1], endDateKey: dates[3], isAllDay: true, startTime: null, durationMinutes: null, hasConflict: false };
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

  const taskBlock: PlannerOccurrence = { ...occurrence, id: 'task:1', occurrenceKey: 'task:1:2026-08-25', kind: 'task', sourceId: 't', title: 'Write report', hasConflict: false };
  const habitBlock: PlannerOccurrence = { ...taskBlock, id: 'habit:1', occurrenceKey: 'habit:1:2026-08-25', kind: 'habit', sourceId: 'h', title: 'Read', startTime: '10:00' };
  const event: PlannerOccurrence = { ...taskBlock, id: 'event:9', occurrenceKey: 'event:9:2026-08-25', kind: 'event', sourceId: 'e', title: 'Standup', startTime: '12:00' };

  it.each([
    ['vertical', 'day', [dates[1]]],
    ['vertical', 'week', dates],
    ['horizontal', 'day', [dates[1]]],
    ['horizontal', 'week', dates],
  ] as const)('draws no completion control on any block (%s, %s view)', (orientation, _view, shown) => {
    const { container } = render(<PlannerSchedule dates={[...shown]} selectedDate={dates[1]} todayKey={dates[1]} orientation={orientation} occurrences={[taskBlock, habitBlock, event]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} onReschedule={vi.fn()} isDone={() => true} />);
    const blocks = container.querySelectorAll('.planner-occurrence');
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const block of blocks) {
      expect(block.querySelector('button, .status-mark')).toBeNull();
    }
  });

  it('marks done habit and task blocks with is-done (and in their label), never other kinds', () => {
    const isDone = vi.fn((item: PlannerOccurrence) => item.kind !== 'habit');
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[taskBlock, habitBlock, event]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} isDone={isDone} />);
    const task = screen.getByRole('button', { name: /^Write report, 2026-08-25 at 08:00, done/ });
    expect(task).toHaveClass('is-done');
    expect(screen.getByRole('button', { name: /^Read, 2026-08-25 at 10:00/ })).not.toHaveClass('is-done');
    // Events are never "done", even if the lookup says so.
    const standup = screen.getByRole('button', { name: /^Standup, 2026-08-25/ });
    expect(standup).not.toHaveClass('is-done');
    expect(standup).not.toHaveAccessibleName(/, done/);
  });

  it.each([['title', 'Outlook review'], ['time', /^08:00/]])('opens a read-only card when its %s is clicked', (_part, text) => {
    const external: PlannerOccurrence = { ...occurrence, kind: 'external', title: 'Outlook review', isReadOnly: true, hasConflict: false };
    const onOpen = vi.fn();
    render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[external]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={onOpen} onReschedule={vi.fn()} />);
    fireEvent.click(within(screen.getByRole('button', { name: /^Outlook review,/ })).getByText(text));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(external);
  });

  describe.each(['pointerCancel', 'lostPointerCapture'] as const)('a gesture ended by %s', (end) => {
    it('puts a dragged card back, saves nothing and allows a new drag', () => {
      usePointerEvents();
      const onReschedule = vi.fn();
      const onOpen = vi.fn();
      render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={60} occurrences={[habitBlock]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={onOpen} onReschedule={onReschedule} />);
      const card = screen.getByRole('button', { name: /^Read,/ });
      card.setPointerCapture = vi.fn();
      const top = card.style.top;
      fireEvent.pointerDown(card, { pointerId: 1, clientY: 100 });
      fireEvent.pointerMove(card, { pointerId: 1, clientY: 160 });
      expect(card).toHaveClass('is-dragging');
      fireEvent[end](card, { pointerId: 1 });
      expect(card).not.toHaveClass('is-dragging');
      expect(card.style.top).toBe(top);
      fireEvent.pointerMove(card, { pointerId: 1, clientY: 200 });
      fireEvent.pointerUp(card, { pointerId: 1, clientY: 200 });
      expect(onReschedule).not.toHaveBeenCalled();
      expect(onOpen).not.toHaveBeenCalled();
      fireEvent.pointerDown(card, { pointerId: 2, clientY: 100 });
      fireEvent.pointerMove(card, { pointerId: 2, clientY: 160 });
      fireEvent.pointerUp(card, { pointerId: 2, clientY: 160 });
      expect(onReschedule).toHaveBeenCalledExactlyOnceWith(habitBlock, '11:00');
    });

    it('creates nothing from an empty slot', () => {
      usePointerEvents();
      const onCreate = vi.fn();
      render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
      const grid = screen.getByRole('gridcell', { name: /^Timeline for/ });
      grid.setPointerCapture = vi.fn();
      fireEvent.pointerDown(grid, { pointerId: 1, clientY: 100 });
      fireEvent[end](grid, { pointerId: 1 });
      fireEvent.pointerUp(grid, { pointerId: 1, clientY: 200 });
      expect(onCreate).not.toHaveBeenCalled();
    });
  });

  describe('lane layout', () => {
    const at = (key: string, title: string, startTime: string, durationMinutes: number, dateKey = dates[1], endDateKey = dateKey): PlannerOccurrence => ({ ...occurrence, id: key, occurrenceKey: key, sourceId: key, title, startTime, durationMinutes, dateKey, endDateKey, hasConflict: false });
    const blockFor = (name: RegExp) => screen.getByRole('button', { name }) as HTMLElement;
    const renderGrid = (items: PlannerOccurrence[], orientation: 'vertical' | 'horizontal' = 'vertical', shown = dates) =>
      render(<PlannerSchedule dates={shown} selectedDate={dates[1]} todayKey={dates[1]} orientation={orientation} occurrences={items} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);

    it('draws an overlapping pair side by side and a lone block full width', () => {
      renderGrid([at('a', 'Team sync', '08:00', 60), at('b', 'Read', '08:30', 60), at('c', 'Lunch', '12:00', 60)]);
      expect(blockFor(/^Team sync,/).style).toMatchObject({ left: 'calc(0% + 2px)', width: 'calc(50% - 4px)' });
      expect(blockFor(/^Read,/).style).toMatchObject({ left: 'calc(50% + 2px)', width: 'calc(50% - 4px)' });
      expect(blockFor(/^Lunch,/).style).toMatchObject({ left: 'calc(0% + 2px)', width: 'calc(100% - 4px)' });
    });

    it('stretches a block across lanes that are free for its whole length', () => {
      renderGrid([at('a', 'Long', '08:00', 240), at('b', 'One', '08:00', 60), at('c', 'Two', '08:00', 60), at('d', 'Later', '10:00', 60)], 'vertical', [dates[1]]);
      expect(blockFor(/^Long,/).style).toMatchObject({ left: 'calc(0% + 2px)', width: 'calc(33.3333% - 4px)' });
      expect(blockFor(/^Later,/).style.left).toBe('calc(33.3333% + 2px)');
      expect(blockFor(/^Later,/).style.width).toBe('calc(66.6667% - 4px)');
    });

    it('lays out the after-midnight part of an overnight item with the next day', () => {
      const overnight = at('night', 'Night shift', '23:00', 120, dates[1], dates[2]);
      renderGrid([overnight, at('early', 'Early run', '00:30', 60, dates[2])]);
      const tuesday = blockFor(/^Night shift, 2026-08-25 at/);
      const continued = blockFor(/^Night shift, 2026-08-26 at/);
      expect(tuesday.style.width).toBe('calc(100% - 4px)');
      expect(continued.style).toMatchObject({ top: '0px', height: '64px', left: 'calc(0% + 2px)', width: 'calc(50% - 4px)' });
      expect(continued).toHaveTextContent('Continued');
      expect(blockFor(/^Early run,/).style).toMatchObject({ left: 'calc(50% + 2px)', width: 'calc(50% - 4px)' });
    });

    it('splits the row height in horizontal orientation', () => {
      renderGrid([at('a', 'Team sync', '08:00', 60), at('b', 'Read', '08:30', 60)], 'horizontal');
      expect(blockFor(/^Team sync,/).style).toMatchObject({ left: '512px', width: '64px', top: 'calc(0% + 2px)', height: 'calc(50% - 4px)' });
      expect(blockFor(/^Read,/).style).toMatchObject({ top: 'calc(50% + 2px)', height: 'calc(50% - 4px)' });
    });

    it.each([[40, '280px', '40px'], [64, '448px', '64px'], [128, '896px', '128px']] as const)('positions and sizes blocks from the hour height (%ipx per hour)', (hourHeight, top, height) => {
      render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={hourHeight} occurrences={[at('a', 'Team sync', '07:00', 60)]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
      expect(blockFor(/^Team sync,/).style).toMatchObject({ top, height });
    });

    it('scales the horizontal axis with the hour height', () => {
      const { container } = render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="horizontal" hourHeight={128} occurrences={[at('a', 'Team sync', '08:30', 30)]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
      expect(blockFor(/^Team sync,/).style).toMatchObject({ left: '1088px', width: '64px' });
      expect((container.querySelector('.planner-schedule') as HTMLElement).style.getPropertyValue('--planner-hour')).toBe('128px');
    });

    it.each([40, 64, 128])('never draws a 5-minute block over the next block at %ipx per hour', (hourHeight) => {
      render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={hourHeight} occurrences={[at('a', 'Wake up', '07:00', 5), at('b', 'Shower', '07:05', 15)]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
      const wake = blockFor(/^Wake up,/);
      const shower = blockFor(/^Shower,/);
      const wakeEnd = parseFloat(wake.style.top) + parseFloat(wake.style.height);
      const sideBySide = wake.style.left !== shower.style.left;
      expect(sideBySide || wakeEnd <= parseFloat(shower.style.top)).toBe(true);
    });

    it('keeps the same time at the top of the viewport when the zoom changes', () => {
      const props = { dates: [dates[1]], selectedDate: dates[1], todayKey: dates[0], orientation: 'vertical' as const, occurrences: [], onSelectDate: vi.fn(), onCreate: vi.fn(), onOpen: vi.fn() };
      const { container, rerender } = render(<PlannerSchedule {...props} hourHeight={64} />);
      const scroller = container.querySelector('.planner-scroll') as HTMLElement;
      // Opens at 06:00.
      expect(scroller.scrollTop).toBe(6 * 64);
      scroller.scrollTop = 7.5 * 64;
      fireEvent.scroll(scroller);
      rerender(<PlannerSchedule {...props} hourHeight={128} />);
      expect(scroller.scrollTop).toBe(7.5 * 128);
      rerender(<PlannerSchedule {...props} hourHeight={40} />);
      expect(scroller.scrollTop).toBe(7.5 * 40);
    });

    it.each([['vertical', 'scrollTop'], ['horizontal', 'scrollLeft']] as const)('keeps the visible time when zooming out clamps the %s scroll offset first', (orientation, prop) => {
      const props = { dates: [dates[1]], selectedDate: dates[1], todayKey: dates[0], orientation, occurrences: [], onSelectDate: vi.fn(), onCreate: vi.fn(), onOpen: vi.fn() };
      const viewport = 520;
      const { container, rerender } = render(<PlannerSchedule {...props} hourHeight={64} />);
      const scroller = container.querySelector('.planner-scroll') as HTMLElement;
      // Like a browser, the scroll offset is always clamped to the canvas as it is currently sized.
      let current = 0;
      let canvasHour = 64;
      const maxOffset = () => 24 * canvasHour - viewport;
      Object.defineProperty(scroller, prop, { configurable: true, get: () => Math.min(current, maxOffset()), set: (value: number) => { current = Math.max(0, Math.min(value, maxOffset())); } });
      const zoomTo = (next: number) => {
        canvasHour = next;
        rerender(<PlannerSchedule {...props} hourHeight={next} />);
        fireEvent.scroll(scroller);
      };
      scroller[prop] = 6.5 * 64;
      fireEvent.scroll(scroller);
      zoomTo(128);
      expect(current).toBe(6.5 * 128);
      zoomTo(40);
      expect(current).toBe(6.5 * 40);
      zoomTo(64);
      expect(current).toBe(6.5 * 64);
    });

    it.each([
      ['a click', 3, 5, '07:00', 60],
      ['a drag inside one 5-minute mark', 1, 9, '07:00', 5],
      ['a drag across marks', 0, 64, '07:00', 35],
    ] as const)('creates from %s with 5-minute precision at 128px per hour', (_case, fromPx, toPx, startTime, duration) => {
      usePointerEvents();
      const onCreate = vi.fn();
      render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={128} occurrences={[]} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={vi.fn()} />);
      const grid = screen.getByRole('gridcell', { name: /^Timeline for/ });
      grid.setPointerCapture = vi.fn();
      // jsdom grid rect starts at 0, so clientY is the offset; 07:00 is 896px at 128px/h.
      fireEvent.pointerDown(grid, { pointerId: 1, clientY: 896 + fromPx });
      fireEvent.pointerUp(grid, { pointerId: 1, clientY: 896 + toPx });
      expect(onCreate).toHaveBeenCalledWith(dates[1], startTime, duration);
    });

    it('snaps drag-to-reschedule to 5-minute marks at the current zoom', () => {
      const onReschedule = vi.fn();
      render(<PlannerSchedule dates={[dates[1]]} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" hourHeight={128} occurrences={[{ ...at('a', 'Read', '08:00', 30), kind: 'habit' }]} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} onReschedule={onReschedule} />);
      const block = blockFor(/^Read,/);
      block.setPointerCapture = vi.fn();
      usePointerEvents();
      fireEvent.pointerDown(block, { pointerId: 1, clientY: 100 });
      // 128px/h → 10 minutes is ~21.3px; 22px rounds to 10 minutes.
      fireEvent.pointerMove(block, { pointerId: 1, clientY: 122 });
      fireEvent.pointerUp(block, { pointerId: 1, clientY: 122 });
      expect(onReschedule).toHaveBeenCalledWith(expect.objectContaining({ title: 'Read' }), '08:10');
    });

    it('packs short blocks by their drawn size, which grows to the minimum', () => {
      renderGrid([at('a', 'Quick call', '08:00', 5), at('b', 'Focus', '08:15', 60)]);
      expect(blockFor(/^Quick call,/).style.height).toBe('28px');
      expect(blockFor(/^Focus,/).style.left).toBe('calc(50% + 2px)');
    });
  });
});


describe('all-day blocks and breaks', () => {
  it('keeps repeated all-day break habits as separate pills with distinct done states', () => {
    const items = dates.slice(0, 3).map((dateKey) => ({ ...occurrence, kind: 'habit' as const, dateKey, endDateKey: dateKey, occurrenceKey: `habit:1:${dateKey}`, isAllDay: true, startTime: null, durationMinutes: null, isBreakDay: true }));
    const { container } = render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="horizontal" occurrences={items} isDone={(item) => item.dateKey === dates[1]} lateDaysFor={() => 3} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const wideLane = screen.getByLabelText('All-day events');
    expect(within(wideLane).getAllByRole('button')).toHaveLength(3);
    const done = within(wideLane).getByRole('button', { name: /all day, done, On break/ });
    expect(done).toHaveClass('is-done', 'is-on-break');
    expect(within(wideLane).getAllByRole('button', { name: /not done, On break/ })).toHaveLength(2);
    expect(container.querySelector('.planner-occurrence')).not.toBeInTheDocument();
    expect(wideLane).not.toHaveTextContent(/Late|Conflict|null|1440/);
  });

  it.each(['habit', 'task'] as const)('opens an all-day %s once without creating or dragging', (kind) => {
    const item = { ...occurrence, kind, isAllDay: true, startTime: null, durationMinutes: null };
    const onOpen = vi.fn(); const onCreate = vi.fn(); const onReschedule = vi.fn();
    const { container } = render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[item]} isDone={() => true} onSelectDate={vi.fn()} onCreate={onCreate} onOpen={onOpen} onReschedule={onReschedule} />);
    const pills = screen.getAllByRole('button', { name: /Deep work, all day.*done/ });
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(pill).toHaveClass('is-done');
      expect(pill.querySelector('.status-mark--done')).toBeInTheDocument();
      expect(pill).not.toHaveAttribute('draggable', 'true');
      fireEvent.pointerDown(pill); fireEvent.pointerMove(pill); fireEvent.pointerUp(pill); fireEvent.click(pill);
    }
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onCreate).not.toHaveBeenCalled(); expect(onReschedule).not.toHaveBeenCalled();
    expect(container.querySelector('.planner-occurrence')).not.toBeInTheDocument();
    expect(container.querySelector('.planner-mobile-all-day')).not.toHaveTextContent(/null|1440|00:00/);
  });

  it.each([false, true])('keeps break habits readable with done=%s and hides late and conflict labels', (done) => {
    const item = { ...occurrence, kind: 'habit' as const, isBreakDay: true };
    const { container } = render(<PlannerSchedule dates={dates} selectedDate={dates[1]} todayKey={dates[1]} orientation="vertical" occurrences={[item]} isDone={() => done} lateDaysFor={() => 3} onSelectDate={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} />);
    const card = screen.getByRole('button', { name: /Deep work.*On break/ });
    expect(card).toHaveClass('is-on-break');
    expect(card.classList.contains('is-done')).toBe(done);
    expect(card).not.toHaveAccessibleName(/late|conflict/i);
    expect(container).not.toHaveTextContent(/Late|Conflict/);
  });
});
