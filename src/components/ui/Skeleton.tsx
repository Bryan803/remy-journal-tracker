import type { ReactNode } from 'react';

type SkeletonProps = { className?: string; children?: ReactNode };

// Defaults apply only when the caller does not set its own radius or fill, so `rounded-full` or a hero tint
// is never fighting a default class of equal specificity.
const radius = (className: string, fallback: string) => (/(^|\s|:)rounded/.test(className) ? '' : fallback);
const fill = (className: string) => (/(^|\s|:)bg-/.test(className) ? '' : 'bg-[var(--secondary)]');

export function SkeletonPage({ className = '', children }: SkeletonProps) {
  return (
    <div className={className}>
      <div aria-hidden="true" className="motion-safe:animate-pulse">{children}</div>
      <span role="status" className="sr-only">Loading…</span>
    </div>
  );
}

export function SkeletonBlock({ className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`max-w-full ${radius(className, 'rounded-xl')} ${fill(className)} ${className}`} />;
}

export function SkeletonLine({ className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`h-4 max-w-full ${radius(className, 'rounded-full')} ${fill(className)} ${className}`} />;
}

/**
 * One line of text: the wrapper takes the real line box height (`h-5` for text-sm, `h-7` for text-xl …) and the
 * bar sits centred inside it, so the skeleton and the loaded text occupy the same vertical space.
 */
export function SkeletonText({ className = 'h-5', bar = 'w-1/2' }: { className?: string; bar?: string }) {
  return <div aria-hidden="true" className={`flex items-center ${className}`}><div className={`h-[62%] ${/(^|\s)max-w-/.test(bar) ? '' : 'max-w-full'} ${radius(bar, 'rounded-full')} ${fill(bar)} ${bar}`} /></div>;
}

export function SkeletonCard({ className = '', children }: SkeletonProps) {
  return <div aria-hidden="true" className={`min-w-0 border border-[var(--border)] bg-[var(--card)] ${radius(className, 'rounded-[1.25rem]')} ${className}`}>{children}</div>;
}

export function SkeletonRow({ className = '' }: SkeletonProps) {
  return (
    <div aria-hidden="true" className={`flex min-h-14 items-center gap-3 ${className}`}>
      <SkeletonBlock className="h-6 w-6 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2"><SkeletonLine className="w-2/3" /><SkeletonLine className="w-1/3" /></div>
    </div>
  );
}
