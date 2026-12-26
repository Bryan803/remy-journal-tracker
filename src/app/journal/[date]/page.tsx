import { redirect } from 'next/navigation';
import Link from 'next/link';
import { loadJournalPageEntry } from '@/lib/journal-page';
import { buttonClass } from '@/components/ui';
import {
  JournalDateNavigation,
  JournalEntryView,
} from '@/components/journal';
import { ChevronLeftIcon } from '@/components/ui/strokeIcon';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function JournalEntryPage({ params }: PageProps) {
  const { date } = await params;
  const { supabase, entry, timeZone } = await loadJournalPageEntry(date);
  if (!entry) redirect(`/journal/${date}/edit`);

  const { data: attachments } = await supabase.from('journal_attachments').select('*').eq('entry_id', entry.id).order('position');

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link href="/journal" className={buttonClass('ghost', 'sm')}>
          <ChevronLeftIcon className="w-5 h-5" />
          Back to Journal
        </Link>

        <JournalDateNavigation date={date} timeZone={timeZone} />
      </div>

      <JournalEntryView
        entry={entry}
        attachments={attachments ?? []}
      />
    </div>
  );
}
