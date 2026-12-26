import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalAttachmentGallery } from '@/components/journal/JournalAttachmentGallery';
import { createSignedJournalImageUrl } from '@/lib/storage/journal';

vi.mock('@/lib/storage/journal', () => ({
  createSignedJournalImageUrl: vi.fn(),
}));

const attachments = [
  {
    id: 'attachment-1',
    entry_id: 'entry-1',
    type: 'image' as const,
    url: 'user-1/image-1.webp',
    caption: 'First image',
    position: 0,
    created_at: '2026-07-30T00:00:00.000Z',
  },
  {
    id: 'attachment-2',
    entry_id: 'entry-1',
    type: 'image' as const,
    url: 'user-1/image-2.webp',
    caption: 'Second image',
    position: 1,
    created_at: '2026-07-30T00:00:00.000Z',
  },
];

describe('JournalAttachmentGallery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createSignedJournalImageUrl).mockImplementation(async (path) => ({
      path,
      signedUrl: `https://example.com/${path}?token=fresh`,
      url: `https://example.com/${path}?token=fresh`,
    }));
  });

  it('opens a full-screen viewer with navigation and download', async () => {
    render(<JournalAttachmentGallery attachments={attachments} />);

    const firstThumbnail = await screen.findByRole('button', {
      name: 'Open image 1 of 2',
    });
    firstThumbnail.focus();
    fireEvent.click(firstThumbnail);

    expect(screen.getByRole('dialog', { name: 'Image viewer' })).toBeVisible();
    expect(screen.getByText('Image 1 of 2')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Download image' })).toHaveAttribute(
      'download'
    );
    expect(screen.getByRole('button', { name: 'Previous image' })).toBeDisabled();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('Image 2 of 2')).toBeVisible();
    expect(screen.getByTestId('lightbox-image')).toHaveAttribute(
      'alt',
      'Second image'
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Image viewer' })).toBeNull()
    );
    expect(firstThumbnail).toHaveFocus();
  });

  it('zooms, resets, pans, and refreshes a failed signed URL once', async () => {
    render(<JournalAttachmentGallery attachments={attachments} />);

    await screen.findByRole('button', { name: 'Open image 1 of 2' });
    const firstImage = screen.getByAltText('First image');
    fireEvent.error(firstImage);
    await waitFor(() =>
      expect(createSignedJournalImageUrl).toHaveBeenCalledTimes(3)
    );
    fireEvent.error(firstImage);
    expect(createSignedJournalImageUrl).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole('button', { name: 'Open image 1 of 2' }));
    await screen.findByRole('button', { name: 'Zoom in' });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent(
      '125%'
    );

    const viewerImage = screen.getByTestId('lightbox-image');
    fireEvent(viewerImage.parentElement as HTMLElement, new MouseEvent('pointerdown', {
      bubbles: true,
      clientX: 100,
      clientY: 100,
    }));
    fireEvent(viewerImage.parentElement as HTMLElement, new MouseEvent('pointermove', {
      bubbles: true,
      clientX: 130,
      clientY: 110,
    }));
    await waitFor(() =>
      expect(viewerImage).toHaveStyle(
        'transform: translate3d(30px, 10px, 0) scale(1.25)'
      )
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent(
      '100%'
    );
  });

  it('refreshes again when a later link expires, without looping on a missing file', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let token = 0;
      vi.mocked(createSignedJournalImageUrl).mockImplementation(async (path) => {
        token += 1;
        return { path, signedUrl: `https://example.com/${path}?token=${token}`, url: '' };
      });
      render(<JournalAttachmentGallery attachments={[attachments[0]]} />);
      const image = await screen.findByAltText('First image');
      fireEvent.error(image);
      await waitFor(() => expect(image).toHaveAttribute('src', expect.stringContaining('token=2')));
      fireEvent.error(image);
      expect(createSignedJournalImageUrl).toHaveBeenCalledTimes(2);

      vi.setSystemTime(Date.now() + 61 * 60 * 1000);
      fireEvent.error(image);
      await waitFor(() => expect(image).toHaveAttribute('src', expect.stringContaining('token=3')));
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries again after a refresh that failed', async () => {
    render(<JournalAttachmentGallery attachments={[attachments[0]]} />);
    const image = await screen.findByAltText('First image');
    vi.mocked(createSignedJournalImageUrl).mockResolvedValueOnce(null);
    await act(async () => { fireEvent.error(image); });
    await act(async () => { fireEvent.error(image); });
    expect(createSignedJournalImageUrl).toHaveBeenCalledTimes(3);
  });
});
