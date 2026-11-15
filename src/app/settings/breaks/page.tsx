import Link from 'next/link';
import { redirect } from 'next/navigation';
import { listBreaks } from '@/actions/breaks';
import { BreaksManager } from '@/components/settings/BreaksManager';
import { buttonClass } from '@/components/ui';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { createClient } from '@/lib/supabase/server';
import type { Profile } from '@/types/database';

export default async function BreaksSettingsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { add } = await searchParams;
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');
  const [result, profileResult] = await Promise.all([
    listBreaks(),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const timeZone = (profileResult.data as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  return (
    <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6">
      <Link href="/settings" className={buttonClass('ghost', 'sm')}><span aria-hidden="true">←</span> Back to Settings</Link>
      <div className="mt-5"><BreaksManager initialBreaks={result.data ?? []} loadError={Boolean(result.error)} startOpen={add === '1'} todayKey={dateKeyFromDate(new Date(), timeZone)} /></div>
    </div>
  );
}
