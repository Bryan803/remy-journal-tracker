import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { PrivacySettings } from '@/components/settings/PrivacySettings';
import { buttonClass } from '@/components/ui';
import {
  PrivateItems,
  type PrivateHabitItem,
  type PrivateJournalItem,
  type PrivateNoteItem,
} from '@/components/private/PrivateItems';
import type { PrivacySettings as PrivacySettingsRow } from '@/types/database';

export const dynamic = 'force-dynamic';

async function PrivatePage() {
  const [supabase, { data: claims }] = await Promise.all([createClient(), getCurrentUserClaims()]);
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const [settingsResult, unlockCookieIsValid] = await Promise.all([
    supabase
      .from('privacy_settings')
      .select('pin_hash, unlock_duration_minutes')
      .eq('user_id', userId)
      .maybeSingle(),
    isPrivacyUnlocked(),
  ]);
  const settings = settingsResult.data as Pick<PrivacySettingsRow, 'pin_hash' | 'unlock_duration_minutes'> | null;
  const hasPin = Boolean(settings?.pin_hash);
  const unlocked = hasPin && unlockCookieIsValid;

  if (!unlocked) {
    return (
      <div className="mx-auto max-w-xl px-4 py-10">
        <h1 className="text-3xl font-semibold">{hasPin ? 'Private' : 'Create your privacy PIN'}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {hasPin
            ? 'Locked for now — private items stay hidden until you unlock them for this signed-in device.'
            : 'First-time setup — choose a six-digit PIN before the Private area can be used. Creating it will unlock this signed-in device.'}
        </p>
        <PrivacySettings
          hasPin={hasPin}
          duration={settings?.unlock_duration_minutes ?? 15}
        />
      </div>
    );
  }

  const [habits, entries, notes, { data: profile }] = await Promise.all([
    supabase
      .from('habits')
      .select('id, name, is_active')
      .eq('is_private', true)
      .order('name'),
    supabase
      .from('journal_entries')
      .select('id, entry_date, content_markdown')
      .eq('is_private', true)
      .order('entry_date', { ascending: false }),
    supabase
      .from('notes')
      .select('id, title, body, type, reminder_at, is_completed')
      .eq('is_private', true)
      .order('updated_at', { ascending: false }),
    getCurrentProfile(),
  ]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Private</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Unlocked temporarily on this device.
          </p>
        </div>
        <Link href="/settings" className={buttonClass('secondary', 'md')}>
          Privacy settings
        </Link>
      </div>
      <PrivateItems
        timeZone={profile?.timezone ?? 'UTC'}
        habits={(habits.data ?? []) as PrivateHabitItem[]}
        initialEntries={(entries.data ?? []) as PrivateJournalItem[]}
        initialNotes={(notes.data ?? []) as PrivateNoteItem[]}
      />
    </div>
  );
}

export default withServerTimingPage('page:/private', PrivatePage);
