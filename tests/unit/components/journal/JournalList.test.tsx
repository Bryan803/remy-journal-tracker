import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JournalList } from '@/components/journal/JournalList';

describe('JournalList', () => {
  it('renders each journal entry link as a block so cards keep their spacing', () => {
    render(
      <JournalList
        userId="user-1"
        timeZone="UTC"
        initialEntries={[
          {
            id: 'entry-1',
            entry_date: '2026-07-30',
            content_markdown: 'A journal entry',
          },
        ] as never}
      />
    );

    const entryLink = screen.getByRole('link');
    expect(entryLink).toHaveAttribute('href', '/journal/2026-07-30');
    expect(entryLink).toHaveClass('block');
  });
});
