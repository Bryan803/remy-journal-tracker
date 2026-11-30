import { getCurrentProfile } from '@/lib/auth/current';
import Link from 'next/link';
import { listTaskHistory } from '@/actions/task-history';
import { TaskHistoryView } from '@/components/tasks/TaskHistoryView';
import { buttonClass } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function TaskHistoryPage() {
  const result = await listTaskHistory();
  if (result.error) throw result.error;
  const { data } = await getCurrentProfile();
  const timeZone = (data as { timezone: string } | null)?.timezone ?? 'UTC';
  return <div className="mx-auto max-w-4xl py-6"><Link href="/tasks" className={buttonClass('ghost', 'sm')}><span aria-hidden="true">←</span> Tasks</Link><TaskHistoryView initialItems={result.data ?? []} timeZone={timeZone} /></div>;
}
