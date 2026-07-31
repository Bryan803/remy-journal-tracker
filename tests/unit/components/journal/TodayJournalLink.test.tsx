import { render, screen, waitFor } from '@testing-library/react';
import { format } from 'date-fns';
import { describe, expect, it } from 'vitest';
import { TodayJournalLink } from '@/components/journal/TodayJournalLink';

describe('TodayJournalLink', () => {
  it('uses the browser-local calendar date after hydration', async () => {
    render(
      <TodayJournalLink className="button">Write Today</TodayJournalLink>
    );

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Write Today' })).toHaveAttribute(
        'href',
        `/journal/${format(new Date(), 'yyyy-MM-dd')}/edit`
      )
    );
  });
});
