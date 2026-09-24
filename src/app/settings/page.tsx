import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SignOutButton } from '@/components/settings/SignOutButton';
import { PrivacySettings } from '@/components/settings/PrivacySettings';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { CalendarThresholdSetting } from '@/components/settings/CalendarThresholdSetting';
import { TimezoneSetting } from '@/components/settings/TimezoneSetting';
import { createClient } from '@/lib/supabase/server';
import type { PrivacySettings as PrivacySettingsRow, Profile } from '@/types/database';

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  const [privacyResult, profileResult] = await Promise.all([
    supabase
      .from('privacy_settings')
      .select('pin_hash, unlock_duration_minutes')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('calendar_failure_threshold, timezone')
      .eq('id', userId)
      .maybeSingle(),
  ]);
  const privacy = privacyResult.data as Pick<PrivacySettingsRow, 'pin_hash' | 'unlock_duration_minutes'> | null;
  const profile = profileResult.data as Pick<Profile, 'calendar_failure_threshold' | 'timezone'> | null;

  return (
    <div className="mx-auto max-w-3xl px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8">
        <p className="text-sm font-medium text-[var(--accent)]">Make it yours</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">
          Settings
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Organize the little details behind your daily practice.
        </p>
      </div>

      <div className="space-y-4">
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
          <div className="flex min-w-0 items-center gap-4">
            <IconBubble tone="stone"><ThemeIcon className="h-5 w-5" /></IconBubble>
            <div><h2 className="font-semibold text-[var(--card-foreground)]">Appearance</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Choose light, dark, or peach blossom</p></div>
          </div>
          <ThemeToggle />
        </section>
        <CalendarThresholdSetting initialThreshold={profile?.calendar_failure_threshold ?? 65} />
        <TimezoneSetting initialTimeZone={profile?.timezone ?? 'UTC'} />
        <SettingsLink
          href="/settings/categories"
          title="Categories"
          description="Organize your habits into meaningful groups"
          tone="sand"
          icon={<TagIcon className="h-5 w-5" />}
        />
        <SettingsLink
          href="/settings/planner"
          title="Planner & daily logs"
          description="Customize daily-log fields and weekday defaults"
          tone="sage"
          icon={<CalendarPlannerIcon className="h-5 w-5" />}
        />
        <SettingsLink
          href="/settings/journal-templates"
          title="Journal templates"
          description="Create reusable prompts and choose a default"
          tone="sand"
          icon={<BookIcon className="h-5 w-5" />}
        />
        <SettingsLink
          href="/settings/quotes"
          title="Quote library"
          description="Choose the lines that can appear on Home"
          tone="sage"
          icon={<QuoteIcon className="h-5 w-5" />}
        />
        <SettingsLink
          href="/settings/data"
          title="Data management"
          description="Export a backup or bring in a previous habit list"
          tone="sage"
          icon={<DataIcon className="h-5 w-5" />}
        />
        <section className="flex flex-col items-stretch justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <IconBubble tone="blue"><ProfileIcon className="h-5 w-5" /></IconBubble>
            <div><h2 className="font-semibold text-[var(--card-foreground)]">Account</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Manage your current session</p></div>
          </div>
          <SignOutButton />
        </section>
        <SettingsPlaceholder
          title="Notifications"
          description="Gentle reminders, when you need them"
          tone="stone"
          icon={<BellIcon className="h-5 w-5" />}
        />
      </div>
      <PrivacySettings hasPin={Boolean(privacy?.pin_hash)} duration={privacy?.unlock_duration_minutes ?? 15} />
    </div>
  );
}

function SettingsLink({
  href,
  title,
  description,
  tone,
  icon,
}: {
  href: string;
  title: string;
  description: string;
  tone: 'sand' | 'sage';
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] transition-all hover:-translate-y-0.5 hover:border-[var(--ring)] hover:shadow-[0_14px_32px_rgb(48_61_52_/_0.11)]"
    >
      <div className="flex items-center gap-4">
        <IconBubble tone={tone}>{icon}</IconBubble>
        <div>
          <h2 className="font-semibold text-[var(--card-foreground)]">{title}</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {description}
          </p>
        </div>
      </div>
      <ChevronIcon className="h-5 w-5 shrink-0 text-[#99aa9d] transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function SettingsPlaceholder({
  title,
  description,
  tone,
  icon,
}: {
  title: string;
  description: string;
  tone: 'blue' | 'stone';
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 opacity-45">
      <div className="flex items-center gap-4">
        <IconBubble tone={tone}>{icon}</IconBubble>
        <div>
          <h2 className="font-semibold text-[var(--card-foreground)]">{title}</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {description} · Coming soon
          </p>
        </div>
      </div>
    </div>
  );
}

function IconBubble({
  tone,
  children,
}: {
  tone: 'sand' | 'sage' | 'blue' | 'stone';
  children: React.ReactNode;
}) {
  const tones = {
    sand: 'bg-[#eee4d5] text-[#8b6841] dark:bg-[#514332] dark:text-[#e7c890]',
    sage: 'bg-[#e3eee5] text-[#477760] dark:bg-[#314a3a] dark:text-[#b8d8c1]',
    blue: 'bg-[#e2eaed] text-[#52717a] dark:bg-[#33454c] dark:text-[#bcd3d8]',
    stone: 'bg-[#ece8de] text-[#6e7169] dark:bg-[#3c443d] dark:text-[#c6d0c6]',
  };

  return (
    <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${tones[tone]}`}>
      {children}
    </div>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m9 5 7 7-7 7" />
    </svg>
  );
}

function TagIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 0 1 0 2.828l-7 7a2 2 0 0 1-2.828 0l-7-7A1.994 1.994 0 0 1 3 12V7a4 4 0 0 1 4-4Z" />
    </svg>
  );
}

function BookIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 22V5.5Zm2.5 0H20M8 7h8" /></svg>;
}

function DataIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7.5 12 3l8 4.5-8 4.5-8-4.5Zm0 4.5 8 4.5 8-4.5M4 16.5l8 4.5 8-4.5" />
    </svg>
  );
}

function ProfileIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-4 7a7 7 0 0 0-7 7h14a7 7 0 0 0-7-7Z" />
    </svg>
  );
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0 1 18 14.158V11a6.002 6.002 0 0 0-4-5.659V5a2 2 0 1 0-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 1 1-6 0v-1m6 0H9" />
    </svg>
  );
}

function ThemeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v2m0 14v2m9-9h-2M5 12H3m15.36 6.36-1.42-1.42M7.05 7.05 5.64 5.64m12.72 0-1.42 1.42M7.05 16.95l-1.41 1.41M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />
    </svg>
  );
}

function QuoteIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 17h4V9H5v4h2v4Zm10 0h4V9h-6v4h2v4Z" /></svg>;
}

function CalendarPlannerIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" strokeWidth="2"/><path strokeLinecap="round" strokeWidth="2" d="M8 3v4m8-4v4M3 10h18m-9 3v5m-2.5-2.5h5"/></svg>;
}
