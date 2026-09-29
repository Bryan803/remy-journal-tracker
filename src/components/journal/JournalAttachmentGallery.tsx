'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { JournalAttachment } from '@/types/database';
import { createSignedJournalImageUrl } from '@/lib/storage/journal';
import { Spinner } from '@/components/ui/Spinner';
import { ImageLightbox, type LightboxImage } from './ImageLightbox';

interface JournalAttachmentGalleryProps {
  attachments: JournalAttachment[];
}

export function JournalAttachmentGallery({
  attachments,
}: JournalAttachmentGalleryProps) {
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const refreshedPaths = useRef(new Set<string>());

  const refreshSignedUrl = useCallback(async (path: string) => {
    if (refreshedPaths.current.has(path)) return;
    refreshedPaths.current.add(path);

    const signed = await createSignedJournalImageUrl(path);
    if (signed) {
      setSignedUrls((current) => ({
        ...current,
        [signed.path]: signed.signedUrl,
      }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    refreshedPaths.current.clear();

    void Promise.all(
      attachments.map((attachment) =>
        createSignedJournalImageUrl(attachment.url)
      )
    ).then((signed) => {
      if (!active) return;
      setSignedUrls(
        Object.fromEntries(
          signed.flatMap((item) => (item ? [[item.path, item.signedUrl]] : []))
        )
      );
    });

    return () => {
      active = false;
    };
  }, [attachments]);

  if (attachments.length === 0) {
    return null;
  }

  const images: LightboxImage[] = attachments.flatMap((attachment) => {
    const src = signedUrls[attachment.url];
    return src
      ? [
          {
            id: attachment.id,
            path: attachment.url,
            src,
            alt: [attachment.original_filename, attachment.entry_date, attachment.caption].filter(Boolean).join(' · ') || 'Journal attachment',
          },
        ]
      : [];
  });

  const selectedImage =
    activeIndex === null
      ? null
      : images.findIndex((image) => image.id === attachments[activeIndex]?.id);
  const lightboxIndex = selectedImage === null || selectedImage < 0 ? 0 : selectedImage;

  return (
    <section aria-labelledby="journal-attachments-heading">
      <h2
        id="journal-attachments-heading"
        className="mb-3 text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        Attachments
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {attachments.map((attachment) => (
          <figure
            key={attachment.id}
            className="aspect-square overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-800"
          >
            {signedUrls[attachment.url] ? (
              <button
                type="button"
                onClick={() => setActiveIndex(attachments.indexOf(attachment))}
                className="h-full w-full cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-inset focus:ring-green-500"
                aria-label={`Open image ${attachments.indexOf(attachment) + 1} of ${attachments.length}`}
              >
                {/* User uploads use short-lived URLs from the private storage bucket. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={signedUrls[attachment.url]}
                  alt={attachment.original_filename ?? attachment.caption ?? 'Journal attachment'}
                  onError={() => void refreshSignedUrl(attachment.url)}
                  className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
                />
              </button>
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Spinner size="sm" />
              </div>
            )}
          </figure>
        ))}
      </div>

      {activeIndex !== null && images.length > 0 && (
        <ImageLightbox
          images={images}
          activeIndex={lightboxIndex}
          onActiveIndexChange={(nextIndex) => {
            const nextImage = images[nextIndex];
            const nextAttachmentIndex = attachments.findIndex(
              (attachment) => attachment.id === nextImage?.id
            );
            setActiveIndex(nextAttachmentIndex >= 0 ? nextAttachmentIndex : null);
          }}
          onClose={() => setActiveIndex(null)}
          onRefreshImage={(path) => void refreshSignedUrl(path)}
        />
      )}
    </section>
  );
}
