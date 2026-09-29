'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

// SSR-safe layout effect.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Props = {
  /** The element the layer is positioned against. */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Whether the layer is shown. */
  open: boolean;
  /** Called when a pointerdown happens outside both the anchor and the layer. */
  onDismiss?: () => void;
  /** Horizontal alignment relative to the anchor. */
  align?: 'start' | 'end' | 'stretch';
  /** Gap in px between the anchor and the layer. */
  gap?: number;
  className?: string;
  children: ReactNode;
};

type Placement = { top: number; left: number; minWidth: number; maxHeight: number; placement: 'top' | 'bottom' };

const VIEWPORT_MARGIN = 8;

function computePlacement(anchor: DOMRect, content: { width: number; height: number }, align: NonNullable<Props['align']>, gap: number): Placement {
  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;
  const spaceBelow = viewportH - anchor.bottom - gap - VIEWPORT_MARGIN;
  const spaceAbove = anchor.top - gap - VIEWPORT_MARGIN;
  // Flip up only when there isn't enough room below AND there is more room above.
  const openUp = content.height > spaceBelow && spaceAbove > spaceBelow;
  const available = Math.max(0, openUp ? spaceAbove : spaceBelow);
  const maxHeight = Math.max(48, Math.min(content.height, available));

  const width = Math.max(content.width, align === 'stretch' ? anchor.width : 0);
  let left = align === 'end' ? anchor.right - width : anchor.left;
  // Clamp horizontally to the viewport.
  left = Math.min(Math.max(VIEWPORT_MARGIN, left), Math.max(VIEWPORT_MARGIN, viewportW - width - VIEWPORT_MARGIN));

  const top = openUp
    ? Math.max(VIEWPORT_MARGIN, anchor.top - gap - maxHeight)
    : anchor.bottom + gap;

  return { top, left, minWidth: align === 'stretch' ? anchor.width : 0, maxHeight, placement: openUp ? 'top' : 'bottom' };
}

export function FloatingLayer({ anchorRef, open, onDismiss, align = 'stretch', gap = 4, className = '', children }: Props) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);

  const reposition = () => {
    const anchor = anchorRef.current;
    const layer = layerRef.current;
    if (!anchor || !layer) return;
    const rect = anchor.getBoundingClientRect();
    // Measure natural content size (scrollHeight ignores the applied maxHeight clamp).
    const content = { width: layer.scrollWidth, height: layer.scrollHeight };
    const p = computePlacement(rect, content, align, gap);
    setStyle({ position: 'fixed', top: p.top, left: p.left, minWidth: p.minWidth || undefined, maxHeight: p.maxHeight, overflowY: 'auto' });
  };

  useIsoLayoutEffect(() => {
    if (!open) { setStyle(null); return; }
    reposition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handle = () => reposition();
    // Capture-phase scroll so nested scroll containers also trigger a reposition.
    window.addEventListener('scroll', handle, true);
    window.addEventListener('resize', handle);
    return () => {
      window.removeEventListener('scroll', handle, true);
      window.removeEventListener('resize', handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !onDismiss) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (layerRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onDismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onDismiss]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div ref={layerRef} className={className} style={style ?? { position: 'fixed', visibility: 'hidden' }}>
      {children}
    </div>,
    document.body,
  );
}
