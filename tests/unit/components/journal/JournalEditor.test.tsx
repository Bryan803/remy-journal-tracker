import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalEditor } from '@/components/journal/JournalEditor';
import { ToastProvider } from '@/components/ui/Toast';
import { upsertJournalEntry } from '@/actions/journal';

vi.mock('next/dynamic', () => ({
  default: () =>
    ({
      value,
      onChange,
      textareaProps,
    }: {
      value?: string;
      onChange?: (value: string) => void;
      textareaProps?: { placeholder?: string };
    }) => (
      <textarea
        placeholder={textareaProps?.placeholder}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
      />
    ),
}));

vi.mock('@/actions/journal', () => ({
  upsertJournalEntry: vi.fn(),
  addAttachment: vi.fn(),
}));

vi.mock('@/components/journal/AttachmentGrid', () => ({
  AttachmentGrid: () => null,
}));

describe('JournalEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('confirms a successful manual save', async () => {
    vi.mocked(upsertJournalEntry).mockResolvedValue({
      data: {
        id: 'entry-1',
        user_id: 'user-1',
        entry_date: '2026-07-30',
        content_markdown: 'A saved entry',
        created_at: '2026-07-30T00:00:00.000Z',
        updated_at: '2026-07-30T00:00:00.000Z',
      },
      error: null,
    } as never);

    render(
      <ToastProvider>
        <JournalEditor
          userId="user-1"
          date="2026-07-30"
          initialEntry={null}
        />
      </ToastProvider>
    );

    fireEvent.change(
      screen.getByPlaceholderText('Write your thoughts for today...'),
      { target: { value: 'A saved entry' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(upsertJournalEntry).toHaveBeenCalledWith(
        'user-1',
        '2026-07-30',
        'A saved entry'
      )
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Entry saved');
  });
});
