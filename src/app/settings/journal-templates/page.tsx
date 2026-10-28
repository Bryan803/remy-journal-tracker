import Link from 'next/link';
import { getJournalTemplates } from '@/actions/journal-templates';
import { JournalTemplateManager } from '@/components/settings/JournalTemplateManager';
import { buttonClass } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function JournalTemplatesSettingsPage() {
  const templates = await getJournalTemplates();
  if (templates.error) throw templates.error;
  return <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6"><Link href="/settings" className={buttonClass('ghost', 'sm')}><span aria-hidden="true">←</span> Back to Settings</Link><div className="mt-5"><JournalTemplateManager initialTemplates={templates.data} /></div></div>;
}
