import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrivateItems } from '@/components/private/PrivateItems';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/habits', () => ({ setHabitsArchived: vi.fn() }));
vi.mock('@/actions/private-items', () => ({
  deletePrivateItem: vi.fn(),
  makePrivateItemPublic: vi.fn(),
  setPrivateReminderCompleted: vi.fn(),
}));

describe('PrivateItems', () => {
  it.each([
    ['Asia/Jakarta', 'Reminder · 25 December 2026, 01:00'],
    ['America/Los_Angeles', 'Reminder · 24 December 2026, 10:00'],
  ])('shows a reminder time in the profile zone %s', (timeZone, label) => {
    render(
      <PrivateItems
        timeZone={timeZone}
        habits={[]}
        initialEntries={[]}
        initialNotes={[{ id: 'note', title: 'Call', body: '', type: 'reminder', reminder_at: '2026-12-24T18:00:00Z', is_completed: false }]}
      />,
    );
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('offers Archive for a private habit and Restore for an archived one, never Delete', () => {
    render(
      <PrivateItems
        timeZone="UTC"
        habits={[{ id: 'read', name: 'Read', is_active: true }, { id: 'swim', name: 'Swim', is_active: false }]}
        initialEntries={[]}
        initialNotes={[]}
      />,
    );
    const card = (name: string) => within(screen.getByRole('heading', { name }).closest('article')!);
    expect(card('Read').getByRole('button', { name: 'Archive' })).toBeInTheDocument();
    expect(card('Read').queryByText('Archived')).not.toBeInTheDocument();
    expect(card('Swim').getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(card('Swim').getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });
});
