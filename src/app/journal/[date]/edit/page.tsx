import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { isMatch } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { JournalDateNavigation, JournalEditor } from '@/components/journal';
import type { JournalEntry, JournalTemplate } from '@/types/database';
import { isPrivacyUnlocked } from '@/lib/privacy';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function JournalEditPage({ params }: PageProps) {
  const { date } = await params;

  if (!isMatch(date, 'yyyy-MM-dd')) {
    notFound();
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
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
  if (entry?.is_private && !(await isPrivacyUnlocked())) {
    redirect('/private');
  }

  const [{ data: attachments, error: attachmentsError }, { data: templates, error: templatesError }] = await Promise.all([
    entry
    ? await supabase
        .from('journal_attachments')
        .select('*')
        .eq('entry_id', entry.id)
        .order('position')
    : { data: [], error: null },
    supabase.from('journal_templates').select('*').eq('user_id', userId).order('is_default', { ascending: false }).order('is_favorite', { ascending: false }).order('updated_at', { ascending: false }),
  ]);

  if (attachmentsError) {
    throw new Error(attachmentsError.message);
  }
  if (templatesError) throw new Error(templatesError.message);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link
          href={entry ? `/journal/${date}` : '/journal'}
          className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
        >
          <ChevronLeftIcon className="w-5 h-5" />
          {entry ? 'Back to Entry' : 'Back to Journal'}
        </Link>

        <JournalDateNavigation date={date} mode="edit" />
      </div>

      <JournalEditor
        userId={userId}
        date={date}
        initialEntry={entry}
        initialAttachments={attachments ?? []}
        templates={(templates ?? []) as JournalTemplate[]}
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
