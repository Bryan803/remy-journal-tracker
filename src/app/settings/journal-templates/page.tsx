import Link from 'next/link';
import { getJournalTemplates } from '@/actions/journal-templates';
import { JournalTemplateManager } from '@/components/settings/JournalTemplateManager';

export const dynamic = 'force-dynamic';

export default async function JournalTemplatesSettingsPage() {
  const templates = await getJournalTemplates();
  if (templates.error) throw templates.error;
  return <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6"><Link href="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#477760] hover:text-[#294f43] dark:text-[#9bc7b4] dark:hover:text-[#d6ecdf]">← Back to Settings</Link><div className="mt-5"><JournalTemplateManager initialTemplates={templates.data} /></div></div>;
}
