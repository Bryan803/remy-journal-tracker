import Link from 'next/link';
import { getCategories } from '@/actions/categories';
import { CategoryManager } from '@/components/settings/CategoryManager';
import { buttonClass } from '@/components/ui';

export default async function CategoriesSettingsPage() {
  const result = await getCategories();
  return <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6">
    <Link href="/settings" className={`mb-5 ${buttonClass('ghost', 'sm')}`}><span aria-hidden="true">←</span> Back to Settings</Link>
    <div className="mb-8"><h1 className="text-3xl font-semibold text-[var(--foreground)]">Categories</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Group habits in a way that feels natural to you.</p></div>
    <CategoryManager initialCategories={result.data ?? []} />
  </div>;
}
