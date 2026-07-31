'use client';

import { useEffect, useState, useRef } from 'react';
import type { JournalAttachment } from '@/types/database';
import {
  createSignedJournalImageUrl,
  uploadJournalImage,
  deleteJournalImage,
} from '@/lib/storage/journal';
import { addAttachment, removeAttachment } from '@/actions/journal';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';

interface AttachmentGridProps {
  entryId: string | null;
  userId: string;
  attachments: JournalAttachment[];
  onAttachmentsChange: (attachments: JournalAttachment[]) => void;
  pendingUploads?: string[];
  onPendingUploadsChange?: (urls: string[]) => void;
}

export function AttachmentGrid({
  entryId,
  userId,
  attachments,
  onAttachmentsChange,
  pendingUploads = [],
  onPendingUploadsChange,
}: AttachmentGridProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<
    'compressing' | 'uploading' | null
  >(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();

  useEffect(() => {
    const paths = [...attachments.map((attachment) => attachment.url), ...pendingUploads];
    void Promise.all(paths.map((path) => createSignedJournalImageUrl(path))).then(
      (signed) => {
        setSignedUrls((current) => ({
          ...current,
          ...Object.fromEntries(
            signed.flatMap((item) => (item ? [[item.path, item.signedUrl]] : []))
          ),
        }));
      }
    );
  }, [attachments, pendingUploads]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    setUploadStage('compressing');

    for (const file of Array.from(files)) {
      try {
        const uploadResult = await uploadJournalImage(file, userId, setUploadStage);
        if (uploadResult.error) {
          addToast(
            `Failed to upload ${file.name}: ${uploadResult.error.message}`,
            'error'
          );
          continue;
        }

        const image = uploadResult.data;
        if (!image) continue;
        setSignedUrls((current) => ({ ...current, [image.path]: image.signedUrl }));
        addToast(
          `Uploaded ${file.name} (${formatFileSize(image.originalSize)} → ${formatFileSize(image.storedSize)})`,
          'success'
        );

        if (entryId) {
          const attachResult = await addAttachment(entryId, 'image', image.path);
          if (attachResult.error) {
            addToast(
              `Failed to save attachment: ${attachResult.error.message}`,
              'error'
            );
            continue;
          }
          if (attachResult.data) {
            onAttachmentsChange([...attachments, attachResult.data]);
          }
        } else {
          onPendingUploadsChange?.([...pendingUploads, image.path]);
        }
      } catch {
        addToast(`Failed to upload ${file.name}`, 'error');
      }
    }

    setIsUploading(false);
    setUploadStage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (attachment: JournalAttachment) => {
    setDeletingId(attachment.id);

    try {
      await deleteJournalImage(attachment.url);
      const result = await removeAttachment(attachment.id);

      if (result.error) {
        addToast('Failed to delete attachment', 'error');
        setDeletingId(null);
        return;
      }

      onAttachmentsChange(attachments.filter((a) => a.id !== attachment.id));
    } catch {
      addToast('Failed to delete attachment', 'error');
    }

    setDeletingId(null);
  };

  const handleDeletePending = async (url: string) => {
    try {
      await deleteJournalImage(url);
      onPendingUploadsChange?.(pendingUploads.filter((u) => u !== url));
    } catch {
      addToast('Failed to delete image', 'error');
    }
  };

  const allImages = [
    ...attachments.map((a) => ({ type: 'saved' as const, data: a })),
    ...pendingUploads.map((url) => ({ type: 'pending' as const, url })),
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300">
          Attachments
        </h3>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 transition-colors"
        >
          {isUploading ? (
            <>
              <Spinner size="sm" />
              {uploadStage === 'compressing' ? 'Compressing...' : 'Uploading...'}
            </>
          ) : (
            <>
              <ImageIcon className="w-4 h-4" />
              Add Image
            </>
          )}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {allImages.length === 0 ? (
        <div className="flex items-center justify-center py-8 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-lg">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No attachments yet
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {allImages.map((item, index) => (
            <div
              key={item.type === 'saved' ? item.data.id : `pending-${index}`}
              className="relative group aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800"
            >
              {signedUrls[item.type === 'saved' ? item.data.url : item.url] ? (
                // User-uploaded URLs are short-lived, authenticated signed URLs.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={signedUrls[item.type === 'saved' ? item.data.url : item.url]}
                  alt={
                    item.type === 'saved'
                      ? (item.data.caption ?? 'Attachment')
                      : 'Pending upload'
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Spinner size="sm" />
                </div>
              )}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors" />
              <button
                onClick={() =>
                  item.type === 'saved'
                    ? handleDelete(item.data)
                    : handleDeletePending(item.url)
                }
                disabled={item.type === 'saved' && deletingId === item.data.id}
                className="absolute top-2 right-2 p-1.5 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 hover:bg-red-600 disabled:opacity-50 transition-all"
                aria-label="Delete attachment"
              >
                {item.type === 'saved' && deletingId === item.data.id ? (
                  <Spinner size="sm" className="text-white" />
                ) : (
                  <TrashIcon className="w-4 h-4" />
                )}
              </button>
              {item.type === 'pending' && (
                <span className="absolute bottom-2 left-2 px-2 py-0.5 text-xs font-medium bg-yellow-500 text-white rounded">
                  Pending
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ImageIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
      />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
      />
    </svg>
  );
}
