import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuoteLibraryManager } from '@/components/settings/QuoteLibraryManager';
import { saveQuote, setQuoteEnabled } from '@/actions/quotes';
import type { Quote } from '@/types/database';

vi.mock('@/actions/quotes', () => ({ saveQuote: vi.fn(), setQuoteEnabled: vi.fn(), deleteQuote: vi.fn() }));

const quote: Quote = { id: 'quote', user_id: 'user', excerpt: 'Begin where you are.', author: 'Author', source: null, is_enabled: true, created_at: '', updated_at: '' };

describe('QuoteLibraryManager', () => {
  it('creates excerpts up to 600 characters with optional attribution', async () => {
    vi.mocked(saveQuote).mockResolvedValue({ data: quote, error: null });
    render(<QuoteLibraryManager initialQuotes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'New quote' }));
    const dialog = screen.getByRole('dialog', { name: 'New quote' });
    const excerpt = within(dialog).getByLabelText('Excerpt');
    expect(excerpt).toHaveAttribute('maxlength', '600');
    fireEvent.change(excerpt, { target: { value: 'Begin where you are.' } });
    fireEvent.change(within(dialog).getByLabelText(/author/i), { target: { value: 'Author' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add quote' }));
    await waitFor(() => expect(saveQuote).toHaveBeenCalledWith({ excerpt: 'Begin where you are.', author: 'Author', source: '', isEnabled: true }, undefined));
  });

  it('keeps disabled quotes in the library', async () => {
    vi.mocked(setQuoteEnabled).mockResolvedValue({ data: { ...quote, is_enabled: false }, error: null });
    render(<QuoteLibraryManager initialQuotes={[quote]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('Disabled')).toBeVisible();
    expect(screen.getByText(/Begin where you are/)).toBeVisible();
  });
});
