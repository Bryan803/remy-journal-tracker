import Link from 'next/link';
import { listTaskHistory } from '@/actions/task-history';
import { TaskHistoryView } from '@/components/tasks/TaskHistoryView';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function TaskHistoryPage() {
  const result = await listTaskHistory();
  if (result.error) throw result.error;
  const supabase = await createClient();
  const { data } = await supabase.from('profiles').select('timezone').maybeSingle();
  const timeZone = (data as { timezone: string } | null)?.timezone ?? 'UTC';
  return <div className="mx-auto max-w-4xl py-6"><Link href="/tasks" className="inline-flex min-h-11 items-center text-sm text-[var(--muted-foreground)]">← Tasks</Link><TaskHistoryView initialItems={result.data ?? []} timeZone={timeZone} /></div>;
}
