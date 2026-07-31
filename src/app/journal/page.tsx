import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { JournalList, TodayJournalLink } from '@/components/journal';

export const dynamic = 'force-dynamic';

export default async function JournalPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    redirect('/login');
  }

  const { data: entries } = await supabase
    .from('journal_entries')
    .select('*')
    .eq('user_id', userId)
    .order('entry_date', { ascending: false })
    .range(0, 9);
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Journal
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Your daily reflections and thoughts
          </p>
        </div>
        <TodayJournalLink
          className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
        >
          <PlusIcon className="w-5 h-5" />
          <span className="hidden sm:inline">Write Today</span>
          <span className="sm:hidden">New</span>
        </TodayJournalLink>
      </div>

      <JournalList userId={userId} initialEntries={entries ?? []} />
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
