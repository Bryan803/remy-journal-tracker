import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BlockConflictPanel, plannerTimeRange } from '@/components/planner/ConflictPanel';
import type { PlannerOccurrence } from '@/types/planner';
vi.mock('@/actions/planner', () => ({ loadPlannerDayOccurrences: vi.fn() }));
const item: PlannerOccurrence = { id: 'h', occurrenceKey: 'habit:h:2026-12-28', kind: 'habit', sourceId: 'h', title: 'Read', dateKey: '2026-12-28', endDateKey: '2026-12-28', startTime: '09:00', durationMinutes: 30, isAllDay: false, isOneOff: true, colorToken: 'sage', calendarId: null, reminderOffsets: [] };
it('offers back to tray instead of skip for a one-off habit', async () => {
  const onAction = vi.fn().mockResolvedValue(null);
  render(<BlockConflictPanel occurrence={item} search={{ items: [item], workingHours: { start: '07:00', end: '22:00' }, timeZone: 'UTC', todayKey: '2026-12-28', loadedThrough: '2027-01-03' }} onAction={onAction} />);
  expect(screen.queryByRole('button', { name: /Skip/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/Only this day is moved/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Back to tray/ }));
  await waitFor(() => expect(onAction).toHaveBeenCalledWith({ type: 'tray', occurrence: item }));
});
it('formats all-day ranges without a synthetic time or duration', () => {
  expect(plannerTimeRange({ ...item, isAllDay: true, startTime: null, durationMinutes: null })).toBe('All day');
});
