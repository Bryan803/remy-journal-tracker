/**
 * LateBadge — small pill showing how many days an item is behind ("Late 2d").
 * Warning tone for 1–2 days, danger from 3. The warning text is mixed 20% toward --foreground because
 * --warning on --warning-soft is only 4.30:1 in the light theme (mixed: 5.19:1). Text is always visible (never colour alone).
 * Renders nothing when `days` is not a positive finite number.
 */
export function LateBadge({ days, className = '' }: { days: number; className?: string }) {
  if (!Number.isFinite(days) || days <= 0) return null;
  const n = Math.floor(days);
  if (n < 1) return null;
  const tone = n >= 3 ? 'danger' : 'warning';
  const toneClass =
    tone === 'danger'
      ? 'text-[var(--danger)] bg-[var(--danger-soft)] border-[color-mix(in_srgb,var(--danger)_30%,transparent)]'
      : 'text-[color-mix(in_srgb,var(--warning)_80%,var(--foreground))] bg-[var(--warning-soft)] border-[color-mix(in_srgb,var(--warning)_30%,transparent)]';
  return (
    <span
      data-tone={tone}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums ${toneClass} ${className}`.trim()}
    >
      {/* aria-label on a role-less span is not announced, so screen readers get the spelled-out text instead. */}
      <span aria-hidden="true">Late {n}d</span>
      <span className="sr-only">{n === 1 ? 'Late 1 day' : `Late ${n} days`}</span>
    </span>
  );
}
