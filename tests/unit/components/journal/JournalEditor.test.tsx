import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalEditor } from '@/components/journal/JournalEditor';
import { ToastProvider } from '@/components/ui/Toast';
import { upsertJournalEntry } from '@/actions/journal';

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
}));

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

vi.mock('@/actions/journal-templates', () => ({ createJournalTemplate: vi.fn() }));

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

  it('saves pending changes before returning to reading mode', async () => {
    vi.mocked(upsertJournalEntry).mockResolvedValue({
      data: {
        id: 'entry-1',
        user_id: 'user-1',
        entry_date: '2026-07-30',
        content_markdown: 'Ready to read',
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
      { target: { value: 'Ready to read' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() =>
      expect(upsertJournalEntry).toHaveBeenCalledWith(
        'user-1',
        '2026-07-30',
        'Ready to read'
      )
    );
    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledWith('/journal/2026-07-30')
    );
    expect(navigation.refresh).not.toHaveBeenCalled();
  });

  it('stays in the editor when Done cannot save', async () => {
    vi.mocked(upsertJournalEntry).mockResolvedValue({
      data: null,
      error: new Error('Save failed'),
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
      { target: { value: 'Do not lose this' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to save entry'
    );
    expect(navigation.push).not.toHaveBeenCalled();
    expect(
      screen.getByPlaceholderText('Write your thoughts for today...')
    ).toHaveValue('Do not lose this');
    expect(screen.getByText('(Unsaved changes)')).toBeInTheDocument();
  });

  it('waits five seconds before autosaving', async () => {
    vi.useFakeTimers();
    vi.mocked(upsertJournalEntry).mockResolvedValue({ data: { id: 'entry-1', user_id: 'user-1', entry_date: '2026-07-30', content_markdown: 'Slow down', created_at: '', updated_at: '' }, error: null } as never);
    render(<ToastProvider><JournalEditor userId="user-1" date="2026-07-30" initialEntry={null} /></ToastProvider>);
    fireEvent.change(screen.getByPlaceholderText('Write your thoughts for today...'), { target: { value: 'Slow down' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
    expect(upsertJournalEntry).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(upsertJournalEntry).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('copies a selected template into the active draft without mutating the template', () => {
    render(<ToastProvider><JournalEditor userId="user-1" date="2026-07-30" initialEntry={null} templates={[{ id: 'template-1', user_id: 'user-1', name: 'Evening reflection', description: null, content: 'What felt meaningful today?', is_favorite: false, is_default: false, created_at: '', updated_at: '' }]} /></ToastProvider>);
    fireEvent.click(screen.getByRole('combobox', { name: 'Choose a template' }));
    fireEvent.click(screen.getByRole('option', { name: 'Evening reflection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByPlaceholderText('Write your thoughts for today...')).toHaveValue('What felt meaningful today?');
  });
});
