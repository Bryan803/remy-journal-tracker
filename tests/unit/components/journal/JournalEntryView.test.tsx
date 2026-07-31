import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JournalEntryView } from '@/components/journal/JournalEntryView';

vi.mock('@/components/journal/JournalAttachmentGallery', () => ({
  JournalAttachmentGallery: () => <div>Attachment gallery</div>,
}));

const entry = {
  id: 'entry-1',
  user_id: 'user-1',
  entry_date: '2026-07-30',
  content_markdown: [
    '# A rendered heading',
    '',
    '**Bold text**',
    '',
    '[External site](https://example.com)',
    '',
    '<span data-unsafe="true">Raw HTML must not render</span>',
  ].join('\n'),
  created_at: '2026-07-30T08:00:00.000Z',
  updated_at: '2026-07-30T09:30:00.000Z',
};

describe('JournalEntryView', () => {
  it('renders Markdown and links to the separate editor', () => {
    render(<JournalEntryView entry={entry} attachments={[]} />);

    expect(
      screen.getByRole('heading', { name: 'A rendered heading' })
    ).toBeInTheDocument();
    expect(screen.getByText('Bold text').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'Edit Entry' })).toHaveAttribute(
      'href',
      '/journal/2026-07-30/edit'
    );
  });

  it('disables raw HTML and opens external links safely', () => {
    const { container } = render(
      <JournalEntryView entry={entry} attachments={[]} />
    );

    expect(container.querySelector('[data-unsafe="true"]')).toBeNull();
    expect(screen.getByText('Raw HTML must not render')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'External site' })).toHaveAttribute(
      'target',
      '_blank'
    );
    expect(screen.getByRole('link', { name: 'External site' })).toHaveAttribute(
      'rel',
      'noopener noreferrer'
    );
  });
});
