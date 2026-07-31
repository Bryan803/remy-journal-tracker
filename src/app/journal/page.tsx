import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { JournalList, TodayJournalLink } from '@/components/journal';
import type { JournalListItem } from '@/types/database';
import { isPrivacyUnlocked } from '@/lib/privacy';

export const dynamic = 'force-dynamic';

export default async function JournalPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  let entriesQuery = supabase
    .from('journal_entries')
    .select('*, journal_attachments(id)')
    .eq('user_id', userId);
  if (!(await isPrivacyUnlocked())) entriesQuery = entriesQuery.eq('is_private', false);
  const { data: entries } = await entriesQuery.order('entry_date', { ascending: false }).range(0, 9);
  return (
    <div className="mx-auto max-w-5xl px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#92764c]">Your quiet corner</p>
          <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
            Journal
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Small moments, held onto a little longer.
          </p>
        </div>
        <TodayJournalLink
          className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#356859] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#294f43] dark:bg-[#78a897] dark:hover:bg-[#629181]"
        >
          <PlusIcon className="w-5 h-5" />
          <span className="hidden sm:inline">Write today</span>
          <span className="sm:hidden">New</span>
        </TodayJournalLink>
      </div>

      <JournalList userId={userId} initialEntries={(entries ?? []) as JournalListItem[]} />
    </div>
  );
}

function PlusIcon({ className }: { className?: string }) {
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
        d="M12 4v16m8-8H4"
      />
    </svg>
  );
}
