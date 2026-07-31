import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttachmentGrid } from '@/components/journal/AttachmentGrid';
import { ToastProvider } from '@/components/ui/Toast';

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
});
