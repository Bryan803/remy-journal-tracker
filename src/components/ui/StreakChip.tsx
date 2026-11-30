/**
 * StreakChip — the on-time counterpart of LateBadge, in the same slot, size and shape ("🔥 5", "🔥 3 wk").
 * Positive tone (the done tokens), never the warning tone. "+" marks a streak that reached the edge of the loaded
 * history. Renders nothing below 2. The label is spoken ("5-day streak"); the emoji is decorative.
 */
export function StreakChip({ count, unit, capped = false, className = '' }: { count: number; unit: 'day' | 'week'; capped?: boolean; className?: string }) {
  if (!Number.isFinite(count)) return null;
  const n = Math.floor(count);
  if (n < 2) return null;
  const label = `${n}-${unit} streak${capped ? ' or more' : ''}`;
  return (
    <span
      role="img"
      aria-label={label}
      className={`inline-flex items-center rounded-full border border-[var(--done-border)] bg-[var(--done-soft)] px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums text-[var(--done)] ${className}`.trim()}
    >
      <span aria-hidden="true">{`🔥 ${n}${capped ? '+' : ''}${unit === 'week' ? ' wk' : ''}`}</span>
    </span>
  );
}
