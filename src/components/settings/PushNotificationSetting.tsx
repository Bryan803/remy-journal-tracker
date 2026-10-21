'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { disablePush, enablePush, getExistingSubscription, isIosNeedsInstall, isPushSupported } from '@/lib/push/client';

type Status = 'loading' | 'unsupported' | 'ios-install' | 'enabled' | 'disabled' | 'denied';

export function PushNotificationSetting() {
  const [status, setStatus] = useState<Status>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      if (!isPushSupported()) { if (active) setStatus(isIosNeedsInstall() ? 'ios-install' : 'unsupported'); return; }
      if (Notification.permission === 'denied') { if (active) setStatus('denied'); return; }
      const sub = await getExistingSubscription();
      if (active) setStatus(sub ? 'enabled' : 'disabled');
    })();
    return () => { active = false; };
  }, []);

  const enable = async () => {
    setBusy(true); setMessage('');
    const error = await enablePush();
    if (error === null) { setStatus('enabled'); setMessage('Reminders enabled on this device.'); }
    else if (error === 'denied') { setStatus('denied'); }
    else if (error === 'unsupported') { setStatus('unsupported'); }
    else if (error === 'no-key') { setMessage('Push is not configured on the server (missing VAPID key).'); }
    else { setMessage('Could not enable reminders. Please try again.'); }
    setBusy(false);
  };

  const disable = async () => {
    setBusy(true); setMessage('');
    await disablePush();
    setStatus('disabled'); setMessage('Reminders disabled on this device.');
    setBusy(false);
  };

  const detail = {
    loading: 'Checking this device…',
    unsupported: 'This browser does not support push notifications.',
    'ios-install': 'On iPhone/iPad, add re;my to your Home Screen first, then enable reminders from the installed app.',
    denied: 'Notifications are blocked. Re-enable them for this site in your browser settings, then reload.',
    enabled: 'Planner reminders are delivered to this device, even when the app is closed.',
    disabled: 'Get Planner reminders as notifications, even when the app is closed.',
  }[status];

  return (
    <section className="flex flex-col items-stretch justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)] sm:flex-row sm:items-center">
      <div className="min-w-0">
        <h2 className="font-semibold text-[var(--card-foreground)]">Notifications</h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{detail}</p>
        {message && <p role="status" aria-live="polite" className="mt-2 text-sm text-[var(--muted-foreground)]">{message}</p>}
      </div>
      <div className="shrink-0">
        {status === 'enabled'
          ? <Button type="button" variant="secondary" onClick={disable} isLoading={busy} disabled={busy}>Disable</Button>
          : <Button type="button" onClick={enable} isLoading={busy} disabled={busy || status === 'loading' || status === 'unsupported' || status === 'ios-install'}>Enable reminders</Button>}
      </div>
    </section>
  );
}
