'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PlusIcon, strokeIcon } from '@/components/ui/strokeIcon';

const DownloadIcon = strokeIcon('M12 3v12m0 0l-4-4m4 4l4-4M5 21h14');
const MinusIcon = strokeIcon('M20 12H4');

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
const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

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
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; panX: number; panY: number } | null>(null);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistanceRef = useRef<number | null>(null);

  const resetView = useCallback(() => {
    setZoom(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
  }, []);

  const changeZoom = useCallback((amount: number) => {
    setZoom((current) => {
      const next = clampZoom(current + amount);
      if (next === MIN_ZOOM) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const changeImage = useCallback((index: number) => {
    onActiveIndexChange(index);
    resetView();
  }, [onActiveIndexChange, resetView]);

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
      } else if (event.key === 'Tab') {
        keepTabInside(event, dialogRef.current);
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
    touchPointsRef.current.set(event.pointerId, point);

    if (touchPointsRef.current.size === 2) {
      const [first, second] = [...touchPointsRef.current.values()];
      pinchDistanceRef.current = Math.hypot(first.x - second.x, first.y - second.y);
      dragRef.current = null;
      setIsDragging(false);
      return;
    }

    if (zoom > MIN_ZOOM) {
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      dragRef.current = { pointerId: event.pointerId, startX: point.x, startY: point.y, panX: pan.x, panY: pan.y };
      setIsDragging(true);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = getPointerPoint(event);
    if (touchPointsRef.current.has(event.pointerId)) touchPointsRef.current.set(event.pointerId, point);

    if (touchPointsRef.current.size === 2 && pinchDistanceRef.current) {
      const [first, second] = [...touchPointsRef.current.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const ratio = distance / pinchDistanceRef.current;
      setZoom((current) => clampZoom(current * ratio));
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
      ref={dialogRef}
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
          href={downloadUrl(image.src)}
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
          onClick={stopThen(onClose)}
          className="rounded-lg bg-white/15 p-2 text-white transition-colors hover:bg-white/25 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Close image viewer"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <button
        type="button"
        onClick={stopThen(() => changeImage(activeIndex - 1))}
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
        onClick={stopThen(() => changeImage(activeIndex + 1))}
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
          onClick={stopThen(() => changeZoom(-ZOOM_STEP))}
          disabled={zoom <= MIN_ZOOM}
          className="rounded-lg p-2 text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Zoom out"
        >
          <MinusIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={stopThen(resetView)}
          className="min-w-16 rounded-lg px-2 py-1 text-sm font-medium text-white hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white"
          aria-label="Reset zoom"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={stopThen(() => changeZoom(ZOOM_STEP))}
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

/** A click handler that keeps the click from reaching the backdrop (which closes the viewer), then runs `action`. */
function stopThen(action: () => void) {
  return (event: ReactMouseEvent) => { event.stopPropagation(); action(); };
}

/** Wraps Tab at the first and last enabled control. */
function keepTabInside(event: KeyboardEvent, dialog: HTMLElement | null) {
  const items = dialog?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
  if (!dialog || !items?.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const inside = dialog.contains(active);
  if (!event.shiftKey && (!inside || active === last)) { event.preventDefault(); first.focus(); }
  else if (event.shiftKey && (!inside || active === first)) { event.preventDefault(); last.focus(); }
}

/** Storage is another origin, where browsers ignore the `download` attribute; this makes storage send the file as a download. */
function downloadUrl(signedUrl: string) {
  const url = new URL(signedUrl);
  url.searchParams.set('download', '');
  return url.toString();
}

function getPointerPoint(event: ReactPointerEvent<HTMLDivElement>) {
  return {
    x: Number.isFinite(event.clientX) ? event.clientX : 0,
    y: Number.isFinite(event.clientY) ? event.clientY : 0,
  };
}
