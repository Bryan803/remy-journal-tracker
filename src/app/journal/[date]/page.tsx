import { getCurrentUserClaims } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { isMatch } from 'date-fns';
import type { JournalEntry } from '@/types/database';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { buttonClass } from '@/components/ui';
import {
  JournalDateNavigation,
  JournalEntryView,
} from '@/components/journal';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function JournalEntryPage({ params }: PageProps) {
  const { date } = await params;

  if (!isMatch(date, 'yyyy-MM-dd')) {
    notFound();
  }

  const [supabase, { data: claims }] = await Promise.all([createClient(), getCurrentUserClaims()]);
  const userId = claims?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const { data: selectedEntry, error: entryError } = await supabase
    .from('journal_entries')
    .select('*')
    .eq('user_id', userId)
    .eq('entry_date', date)
    .maybeSingle();
  const entry = selectedEntry as JournalEntry | null;

  if (entryError) {
    throw new Error(entryError.message);
  }

  if (!entry) {
    redirect(`/journal/${date}/edit`);
  }
  if (entry.is_private && !(await isPrivacyUnlocked())) {
    redirect('/private');
  }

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
        <Link href="/journal" className={buttonClass('ghost', 'sm')}>
          <ChevronLeftIcon className="w-5 h-5" />
          Back to Journal
        </Link>

        <JournalDateNavigation date={date} />
      </div>

      <JournalEntryView
        entry={entry}
        attachments={attachments ?? []}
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
