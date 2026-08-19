import Link from 'next/link';
import type { Category } from '@/types/database';

export function HabitCategoryDirectory({ categories, counts, totalCount }: { categories: Category[]; counts: Record<string, number>; totalCount: number }) {
  const items = [
    ...categories.map((category) => ({ key: category.id, name: category.name, color: category.color, count: counts[category.id] ?? 0 })),
    { key: 'uncategorized', name: 'Uncategorized', color: '#9a9489', count: counts.uncategorized ?? 0 },
  ];
  return <section aria-labelledby="habit-categories-heading"><div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h2 id="habit-categories-heading" className="text-xl font-semibold">Categories</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Open a folder to see and manage its habits.</p></div><Link prefetch={false} href="/habits?category=all" className="interaction-target inline-flex min-h-11 items-center rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold">All habits <span className="ml-2 rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs">{totalCount}</span></Link></div><div data-testid="habit-category-grid" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {items.map((item) => <Link key={item.key} prefetch={false} href={`/habits?category=${encodeURIComponent(item.key)}`} className="group flex min-h-28 items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] transition-all hover:-translate-y-0.5 hover:border-[#b8cfbd] hover:shadow-[0_12px_28px_rgb(48_61_52_/_0.09)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: `${item.color}20`, color: item.color }} aria-hidden="true"><FolderIcon /></span><span className="min-w-0"><span className="block truncate font-semibold text-[var(--card-foreground)]">{item.name}</span><span className="mt-1 block text-sm text-[var(--muted-foreground)]">{item.count} {item.count === 1 ? 'habit' : 'habits'}</span></span><span className="ml-auto text-[var(--muted-foreground)] transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span></Link>)}
  </div></section>;
}

function FolderIcon() {
  return <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75A2.25 2.25 0 0 1 6 4.5h3.19c.6 0 1.17.24 1.59.66l1.06 1.06c.42.42.99.66 1.59.66H18A2.25 2.25 0 0 1 20.25 9v8.25A2.25 2.25 0 0 1 18 19.5H6a2.25 2.25 0 0 1-2.25-2.25V6.75Z" /></svg>;
}
