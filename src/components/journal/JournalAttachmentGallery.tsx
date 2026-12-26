'use client';

import { useState } from 'react';
import type { JournalAttachment } from '@/types/database';
import { Spinner } from '@/components/ui/Spinner';
import { ImageLightbox, type LightboxImage } from './ImageLightbox';
import { useSignedImageUrls } from './useSignedImageUrls';

interface JournalAttachmentGalleryProps {
  attachments: JournalAttachment[];
}

export function JournalAttachmentGallery({
  attachments,
}: JournalAttachmentGalleryProps) {
  const { signedUrls, refresh } = useSignedImageUrls(attachments.map((attachment) => attachment.url));
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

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
        className="mb-3 text-sm font-medium text-[var(--foreground)]"
      >
        Attachments
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {attachments.map((attachment) => (
          <figure
            key={attachment.id}
            className="aspect-square overflow-hidden rounded-lg bg-[var(--secondary)]"
          >
            {signedUrls[attachment.url] ? (
              <button
                type="button"
                onClick={() => setActiveIndex(attachments.indexOf(attachment))}
                className="h-full w-full cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--ring)]"
                aria-label={`Open image ${attachments.indexOf(attachment) + 1} of ${attachments.length}`}
              >
                {/* User uploads use short-lived URLs from the private storage bucket. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={signedUrls[attachment.url]}
                  alt={attachment.original_filename ?? attachment.caption ?? 'Journal attachment'}
                  onError={() => void refresh(attachment.url)}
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
          onRefreshImage={(path) => void refresh(path)}
        />
      )}
    </section>
  );
}
