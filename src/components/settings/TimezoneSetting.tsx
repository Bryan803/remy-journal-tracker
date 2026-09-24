'use client';

import { Select } from '@/components/ui/Select';

import { useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { updateTimeZone } from '@/actions/preferences';
import { Button } from '@/components/ui';

export function TimezoneSetting({ initialTimeZone }: { initialTimeZone: string }) {
  const router = useRouter();
  const detectedTimeZone = useSyncExternalStore(subscribe, getBrowserTimeZone, getServerTimeZone);
  const [selectedTimeZone, setSelectedTimeZone] = useState<string | null>(null);
  const [savedTimeZone, setSavedTimeZone] = useState(initialTimeZone);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const timeZone = selectedTimeZone ?? (initialTimeZone === 'UTC' && detectedTimeZone !== 'UTC' ? detectedTimeZone : initialTimeZone);

  const options = useMemo(() => {
    const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), timeZone]);
    return [...zones].sort();
  }, [timeZone]);

  const save = async () => {
    setSaving(true);
    setMessage('');
    const result = await updateTimeZone(timeZone);
    if (result.error) {
      setMessage(result.error.message);
    } else {
      setSavedTimeZone(timeZone);
      setMessage('Time zone saved.');
      router.refresh();
    }
    setSaving(false);
  };

  const needsBackfill = initialTimeZone === 'UTC' && detectedTimeZone && detectedTimeZone !== 'UTC';

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[var(--accent)]">Calendar</p>
          <label htmlFor="profile-timezone" className="mt-1 block font-semibold text-[var(--card-foreground)]">Time zone</label>
          <p id="profile-timezone-help" className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">Sets when a new day begins for habits, tasks, Planner, and statistics.</p>
          <Select
            id="profile-timezone"
            value={timeZone}
            onChange={(event) => { setSelectedTimeZone(event.target.value); setMessage(''); }}
            aria-describedby="profile-timezone-help"
            className="mt-4 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:max-w-md"
          >
            {options.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
          </Select>
          {needsBackfill && (
            <p className="mt-3 text-sm text-[var(--muted-foreground)]">Your profile still uses UTC. We detected {detectedTimeZone}; save it to align your day boundary.</p>
          )}
          {message && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{message}</p>}
        </div>
        <Button type="button" onClick={save} isLoading={saving} disabled={saving || timeZone === savedTimeZone} className="shrink-0">Save time zone</Button>
      </div>
    </section>
  );
}

function subscribe() {
  return () => undefined;
}

function getBrowserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function getServerTimeZone() {
  return 'UTC';
}
