import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { isValid, parseISO } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { getJournalEntry } from '@/actions/journal';
import { JournalDateNavigation, JournalEditor } from '@/components/journal';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function JournalEntryPage({ params }: PageProps) {
  const { date } = await params;

  const parsedDate = parseISO(date);
  if (!isValid(parsedDate)) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: entry } = await getJournalEntry(user.id, date);
  const { data: attachments } = entry
    ? await supabase
        .from('journal_attachments')
        .select('*')
        .eq('entry_id', entry.id)
        .order('position')
    : { data: [] };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/journal"
          className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
        >
          <ChevronLeftIcon className="w-5 h-5" />
          Back to Journal
        </Link>

        <JournalDateNavigation date={date} />
      </div>

      <JournalEditor
        userId={user.id}
        date={date}
        initialEntry={entry}
        initialAttachments={attachments ?? []}
      />
    </div>
  );
}

function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M15 19l-7-7 7-7"
      />
    </svg>
  );
}
