import Link from 'next/link';
import { getQuotes } from '@/actions/quotes';
import { QuoteLibraryManager } from '@/components/settings/QuoteLibraryManager';
import { buttonClass } from '@/components/ui';

export default async function QuotesSettingsPage() {
  const result = await getQuotes();
  return <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6"><Link href="/settings" className={buttonClass('ghost', 'sm')}><span aria-hidden="true">←</span> Back to Settings</Link><div className="mt-5"><QuoteLibraryManager initialQuotes={result.data ?? []} /></div></div>;
}
