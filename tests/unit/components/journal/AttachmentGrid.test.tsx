import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttachmentGrid } from '@/components/journal/AttachmentGrid';
import { ToastProvider } from '@/components/ui/Toast';
import { addAttachment, removeAttachment } from '@/actions/journal';
import { createSignedJournalImageUrl, deleteJournalImage } from '@/lib/storage/journal';
import type { JournalAttachment } from '@/types/database';

const { mockUploadJournalImage } = vi.hoisted(() => ({
  mockUploadJournalImage: vi.fn(),
}));

vi.mock('@/lib/storage/journal', () => ({
  createSignedJournalImageUrl: vi.fn().mockResolvedValue(null),
  deleteJournalImage: vi.fn(),
  uploadJournalImage: mockUploadJournalImage,
}));

vi.mock('@/actions/journal', () => ({
  addAttachment: vi.fn(),
  removeAttachment: vi.fn(),
}));

describe('AttachmentGrid', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retains every file and its metadata in a multi-select batch before saving the entry', async () => {
    const changed = vi.fn();
    mockUploadJournalImage.mockImplementation(async (file: File) => ({ data: { path: `user-123/2026-09-30/${file.name}`, signedUrl: 'https://example.com/image', originalSize: 20, storedSize: 10, mimeType: 'image/webp' }, error: null }));
    const { container } = render(<ToastProvider><AttachmentGrid entryId={null} userId="user-123" entryDate="2026-09-30" attachments={[]} onAttachmentsChange={vi.fn()} onPendingUploadsChange={changed} /></ToastProvider>);
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['a'], 'one.jpg'), new File(['b'], 'two.jpg')] } });
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith([
      { path: 'user-123/2026-09-30/one.jpg', original_filename: 'one.jpg', entry_date: '2026-09-30', mime_type: 'image/webp', file_size_bytes: 10 },
      { path: 'user-123/2026-09-30/two.jpg', original_filename: 'two.jpg', entry_date: '2026-09-30', mime_type: 'image/webp', file_size_bytes: 10 },
    ]));
  });

  it('shows compression and upload progress, then reports both file sizes', async () => {
    let beginUpload: (() => void) | undefined;
    let finishUpload: (() => void) | undefined;
    const uploadStarted = new Promise<void>((resolve) => {
      beginUpload = resolve;
    });
    const uploadFinished = new Promise<void>((resolve) => {
      finishUpload = resolve;
    });

    mockUploadJournalImage.mockImplementation(
      async (_file: File, _userId: string, onProgress: (stage: string) => void) => {
        onProgress('compressing');
        await uploadStarted;
        onProgress('uploading');
        await uploadFinished;
        return {
          data: {
            path: 'user-123/photo.webp',
            signedUrl: 'https://example.com/photo.webp',
            url: 'https://example.com/photo.webp',
            originalSize: 3 * 1024 * 1024,
            storedSize: 1024 * 1024,
            mimeType: 'image/webp',
            storagePath: 'user-123/photo.webp',
          },
          error: null,
        };
      }
    );

    const { container } = render(
      <ToastProvider>
        <AttachmentGrid
          entryId={null}
          userId="user-123"
          attachments={[]}
          onAttachmentsChange={vi.fn()}
          onPendingUploadsChange={vi.fn()}
        />
      </ToastProvider>
    );

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain('.heic');

    fireEvent.change(input, {
      target: {
        files: [new File(['source image'], 'phone-photo.heic', { type: 'image/heic' })],
      },
    });

    expect(await screen.findByText('Compressing...')).toBeVisible();
    beginUpload?.();
    expect(await screen.findByText('Uploading...')).toBeVisible();
    finishUpload?.();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Uploaded phone-photo.heic (3.0 MB → 1.0 MB)'
      );
    });
  });

  const saved: JournalAttachment = { id: 'row-1', entry_id: 'entry-1', type: 'image', url: 'user-123/a.webp', caption: 'Sunset', position: 0, created_at: '2026-07-30T00:00:00.000Z' };
  const renderGrid = (props: Partial<Parameters<typeof AttachmentGrid>[0]>) =>
    render(<ToastProvider><AttachmentGrid entryId="entry-1" userId="user-123" attachments={[]} onAttachmentsChange={vi.fn()} {...props} /></ToastProvider>);

  it('keeps the file when its row could not be deleted', async () => {
    vi.mocked(removeAttachment).mockResolvedValue({ error: new Error('offline') });
    const changed = vi.fn();
    renderGrid({ attachments: [saved], onAttachmentsChange: changed });
    fireEvent.click(screen.getByRole('button', { name: 'Delete attachment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to delete attachment');
    expect(deleteJournalImage).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it('deletes the row before the file, and says when the file stayed behind', async () => {
    vi.mocked(removeAttachment).mockResolvedValue({ error: null });
    vi.mocked(deleteJournalImage).mockResolvedValue({ error: new Error('offline') });
    const changed = vi.fn();
    renderGrid({ attachments: [saved], onAttachmentsChange: changed });
    fireEvent.click(screen.getByRole('button', { name: 'Delete attachment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted from storage');
    expect(changed).toHaveBeenCalledWith([]);
    expect(vi.mocked(removeAttachment).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(deleteJournalImage).mock.invocationCallOrder[0]);
  });

  it('keeps a pending image that could not be deleted', async () => {
    vi.mocked(deleteJournalImage).mockResolvedValue({ error: new Error('offline') });
    const changed = vi.fn();
    const image = { path: 'user-123/b.webp', original_filename: 'b.jpg', entry_date: '2026-07-30', mime_type: 'image/webp', file_size_bytes: 1 };
    renderGrid({ pendingUploads: [image], onPendingUploadsChange: changed });
    fireEvent.click(screen.getByRole('button', { name: 'Delete attachment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to delete image');
    expect(changed).toHaveBeenLastCalledWith([image]);
  });

  it('removes the uploaded file when its row could not be saved', async () => {
    mockUploadJournalImage.mockResolvedValue({ data: { path: 'user-123/new.webp', originalSize: 20, storedSize: 10, mimeType: 'image/webp' }, error: null });
    vi.mocked(addAttachment).mockResolvedValue({ data: null, error: new Error('refused') });
    vi.mocked(deleteJournalImage).mockResolvedValue({ error: null });
    const uploading = vi.fn();
    const { container } = renderGrid({ onUploadingChange: uploading });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['a'], 'new.jpg')] } });
    await waitFor(() => expect(deleteJournalImage).toHaveBeenCalledExactlyOnceWith('user-123/new.webp'));
    await waitFor(() => expect(uploading.mock.calls).toEqual([[true], [false]]));
  });

  it('gets a new link when an image link has expired', async () => {
    vi.mocked(createSignedJournalImageUrl).mockResolvedValueOnce({ path: saved.url, signedUrl: 'https://example.com/a?token=1', url: '' });
    renderGrid({ attachments: [saved] });
    const image = await screen.findByAltText('Sunset');
    vi.mocked(createSignedJournalImageUrl).mockResolvedValueOnce({ path: saved.url, signedUrl: 'https://example.com/a?token=2', url: '' });
    fireEvent.error(image);
    await waitFor(() => expect(image).toHaveAttribute('src', 'https://example.com/a?token=2'));
  });
});
