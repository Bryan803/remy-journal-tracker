import Link from 'next/link';
import { loadJournalPageEntry } from '@/lib/journal-page';
import { JournalDateNavigation, JournalEditor } from '@/components/journal';
import { buttonClass } from '@/components/ui';
import type { JournalTemplate } from '@/types/database';
import { ChevronLeftIcon } from '@/components/ui/strokeIcon';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ date: string }>;
}

export default async function JournalEditPage({ params }: PageProps) {
  const { date } = await params;
  const { supabase, userId, entry, timeZone } = await loadJournalPageEntry(date);

  const [{ data: attachments, error: attachmentsError }, { data: templates, error: templatesError }] = await Promise.all([
    entry
    ? supabase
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
        <Link href={entry ? `/journal/${date}` : '/journal'} className={buttonClass('ghost', 'sm')}>
          <ChevronLeftIcon className="w-5 h-5" />
          {entry ? 'Back to Entry' : 'Back to Journal'}
        </Link>

        <JournalDateNavigation date={date} timeZone={timeZone} mode="edit" />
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
