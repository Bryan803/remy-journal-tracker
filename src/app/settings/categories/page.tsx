import Link from 'next/link';
import { getCategories } from '@/actions/categories';
import { CategoryManager } from '@/components/settings/CategoryManager';

export default async function CategoriesSettingsPage() {
  const result = await getCategories();
  return <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6">
    <Link prefetch={false} href="/settings" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><span aria-hidden="true">←</span> Back to Settings</Link>
    <div className="mb-8"><p className="text-sm font-medium text-[var(--accent)]">Organization</p><h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">Categories</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Group habits in a way that feels natural to you.</p></div>
    <CategoryManager initialCategories={result.data ?? []} />
  </div>;
}
