import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalDateNavigation } from '@/components/journal/JournalDateNavigation';
import { JournalList } from '@/components/journal/JournalList';
import { TodayJournalLink } from '@/components/journal/TodayJournalLink';

// At 10:30 UTC these are on the previous and the next calendar day.
const BEHIND = 'Pacific/Pago_Pago';
const AHEAD = 'Pacific/Kiritimati';

describe('TodayJournalLink', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T10:30:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('uses the profile calendar date after hydration', () => {
    render(<TodayJournalLink timeZone={BEHIND} className="button">Write Today</TodayJournalLink>);
    expect(screen.getByRole('link', { name: 'Write Today' })).toHaveAttribute('href', '/journal/2026-12-24/edit');
  });

  it('uses the profile calendar date when it is ahead of the browser', () => {
    render(<TodayJournalLink timeZone={AHEAD} className="button">Write Today</TodayJournalLink>);
    expect(screen.getByRole('link', { name: 'Write Today' })).toHaveAttribute('href', '/journal/2026-12-26/edit');
  });

  it('moves on when the page comes back into view after midnight', () => {
    render(<TodayJournalLink timeZone="UTC" className="button">Write Today</TodayJournalLink>);
    vi.setSystemTime(new Date('2026-12-26T00:10:00Z'));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.getByRole('link', { name: 'Write Today' })).toHaveAttribute('href', '/journal/2026-12-26/edit');
  });

  it('gives the date navigation and the empty journal the same day', () => {
    render(<><JournalDateNavigation date="2026-12-20" timeZone={BEHIND} mode="edit" /><JournalList userId="user-1" timeZone={BEHIND} /></>);
    expect(screen.getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/journal/2026-12-24/edit');
    expect(screen.getByRole('link', { name: "Write today's entry" })).toHaveAttribute('href', '/journal/2026-12-24/edit');
  });
});
