'use client';

/**
 * StatusMark — the completion indicator used across every entry card.
 *
 * - not done: a simple empty ring.
 * - done: the "Sign of Mammon" sigil (a ring crossed by a vertical spike with a pointed top and
 *   flared base, and a horizontal shaft ending in a spearhead to the right). The sigil deliberately
 *   overflows the ring, so the drawing box (26px) is larger than the ring (~20px).
 *
 * The mark is decorative (`aria-hidden`); the parent button carries the accessible label.
 * The done-state draw-in animation is disabled under `prefers-reduced-motion`.
 */
export function StatusMark({ done, size = 26, className = '' }: { done: boolean; size?: number; className?: string }) {
  return (
    <span className={`status-mark ${done ? 'status-mark--done' : ''} ${className}`} aria-hidden="true" style={{ display: 'inline-flex', width: size, height: size }}>
      <svg viewBox="0 0 26 26" width={size} height={size} fill="none" role="presentation">
        {/* Ring — ~20px across, centred in the 26px box. */}
        <circle cx="13" cy="13" r="8" stroke="currentColor" strokeWidth={done ? 2 : 1.6} className="status-mark__ring" />
        {done && (
          <g className="status-mark__sigil" fill="currentColor" stroke="currentColor" strokeLinejoin="round">
            {/* Vertical spike: pointed top well above the ring, flaring to a wide base below it. */}
            <path d="M13 1 L14.4 12 L14 24 L13 25.5 L12 24 L11.6 12 Z" strokeWidth="0.5" />
            {/* Horizontal shaft with a spearhead pointing right, overflowing the ring on both sides. */}
            <path d="M3 13 L20 12.2 L20 11 L25 13 L20 15 L20 13.8 L3 13 Z" strokeWidth="0.5" />
          </g>
        )}
      </svg>
    </span>
  );
}
