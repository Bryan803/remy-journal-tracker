'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';

export interface LightboxImage {
  id: string;
  path: string;
  src: string;
  alt: string;
}

interface ImageLightboxProps {
  images: LightboxImage[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onClose: () => void;
  onRefreshImage: (path: string) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

export function ImageLightbox({
  images,
  activeIndex,
  onActiveIndexChange,
  onClose,
  onRefreshImage,
}: ImageLightboxProps) {
  const image = images[activeIndex];
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistanceRef = useRef<number | null>(null);

  const resetView = useCallback(() => {
    setZoom(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
  }, []);

  const changeZoom = useCallback((amount: number) => {
    setZoom((current) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current + amount));
      if (next === MIN_ZOOM) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  const changeImage = useCallback(
    (index: number) => {
      onActiveIndexChange(index);
      resetView();
    },
    [onActiveIndexChange, resetView]
  );

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const unlockScroll = lockScroll();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowLeft' && activeIndex > 0) {
        changeImage(activeIndex - 1);
      } else if (event.key === 'ArrowRight' && activeIndex < images.length - 1) {
        changeImage(activeIndex + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unlockScroll();
      previousFocusRef.current?.focus();
    };
  }, [activeIndex, changeImage, images.length, onClose]);

  if (!image) return null;

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = getPointerPoint(event);
    touchPointsRef.current.set(event.pointerId, {
      x: point.x,
      y: point.y,
    });

    if (touchPointsRef.current.size === 2) {
      const [first, second] = [...touchPointsRef.current.values()];
      pinchDistanceRef.current = Math.hypot(
        first.x - second.x,
        first.y - second.y
      );
      dragRef.current = null;
      setIsDragging(false);
      return;
    }

    if (zoom > MIN_ZOOM) {
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      dragRef.current = {
        pointerId: event.pointerId,
        startX: point.x,
        startY: point.y,
        panX: pan.x,
        panY: pan.y,
      };
      setIsDragging(true);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = getPointerPoint(event);
    if (touchPointsRef.current.has(event.pointerId)) {
      touchPointsRef.current.set(event.pointerId, {
        x: point.x,
        y: point.y,
      });
    }

    if (touchPointsRef.current.size === 2 && pinchDistanceRef.current) {
      const [first, second] = [...touchPointsRef.current.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const ratio = distance / pinchDistanceRef.current;
      setZoom((current) =>
        Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * ratio))
      );
      pinchDistanceRef.current = distance;
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setPan({
      x: drag.panX + point.x - drag.startX,
      y: drag.panY + point.y - drag.startY,
    });
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    touchPointsRef.current.delete(event.pointerId);
    if (touchPointsRef.current.size < 2) {
      pinchDistanceRef.current = null;
    }
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setIsDragging(false);
    }
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    changeZoom(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  };

  const canGoPrevious = activeIndex > 0;
  const canGoNext = activeIndex < images.length - 1;

  // Portaled to the body, like Modal, so no page-level stacking context can put it under the bottom nav.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4"
      onClick={onClose}
    >
      <div
        className="absolute left-4 top-4 text-sm font-medium text-white/80"
        aria-live="polite"
      >
        Image {activeIndex + 1} of {images.length}
      </div>

      <div className="absolute right-4 top-4 flex items-center gap-2">
        <a
          href={image.src}
          download
          onClick={(event) => event.stopPropagation()}
          className="rounded-lg bg-white/15 p-2 text-white transition-colors hover:bg-white/25 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Download image"
        >
          <DownloadIcon className="h-5 w-5" />
        </a>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          className="rounded-lg bg-white/15 p-2 text-white transition-colors hover:bg-white/25 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Close image viewer"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          changeImage(activeIndex - 1);
        }}
        disabled={!canGoPrevious}
        className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus:ring-2 focus:ring-white"
        aria-label="Previous image"
      >
        <ChevronLeftIcon className="h-6 w-6" />
      </button>

      <div
        className="flex h-full w-full items-center justify-center overflow-hidden"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
      >
        {/* Signed URLs are generated for the authenticated user only. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={image.path}
          src={image.src}
          alt={image.alt}
          onError={() => onRefreshImage(image.path)}
          className={`max-h-full max-w-full select-none object-contain ${
            zoom > MIN_ZOOM ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          draggable={false}
          data-testid="lightbox-image"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transition: isDragging ? 'none' : 'transform 120ms ease-out',
          }}
        />
      </div>

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          changeImage(activeIndex + 1);
        }}
        disabled={!canGoNext}
        className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus:ring-2 focus:ring-white"
        aria-label="Next image"
      >
        <ChevronRightIcon className="h-6 w-6" />
      </button>

      <p className="absolute bottom-24 max-w-[80vw] break-words rounded-xl bg-black/60 px-3 py-2 text-center text-sm text-white">{image.alt}</p>
      <div className="absolute bottom-4 flex items-center gap-2 rounded-xl bg-black/60 p-2">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            changeZoom(-ZOOM_STEP);
          }}
          disabled={zoom <= MIN_ZOOM}
          className="rounded-lg p-2 text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Zoom out"
        >
          <MinusIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            resetView();
          }}
          className="min-w-16 rounded-lg px-2 py-1 text-sm font-medium text-white hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Reset zoom"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            changeZoom(ZOOM_STEP);
          }}
          disabled={zoom >= MAX_ZOOM}
          className="rounded-lg p-2 text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Zoom in"
        >
          <PlusIcon className="h-5 w-5" />
        </button>
      </div>
    </div>,
    document.body
  );
}

function getPointerPoint(event: ReactPointerEvent<HTMLDivElement>) {
  return {
    x: Number.isFinite(event.clientX) ? event.clientX : 0,
    y: Number.isFinite(event.clientY) ? event.clientY : 0,
  };
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function DownloadIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
    </svg>
  );
}

function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function MinusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}
