'use client';

import { useState, useTransition } from 'react';
import { lockPrivate, removePrivacyPin, setPrivacyPin, unlockPrivate } from '@/actions/privacy';
import { Button } from '@/components/ui';

export function PrivacySettings({ hasPin: initialHasPin, duration }: { hasPin: boolean; duration: number }) {
  const [hasPin, setHasPin] = useState(initialHasPin);
  const [pin, setPin] = useState('');
  const [minutes, setMinutes] = useState(duration);
  const [message, setMessage] = useState('');
  const [pending, start] = useTransition();
  const run = (kind: 'set' | 'unlock' | 'remove' | 'lock') => start(async () => {
    const result = kind === 'set' ? await setPrivacyPin(pin, minutes) : kind === 'unlock' ? await unlockPrivate(pin) : kind === 'remove' ? await removePrivacyPin(pin) : (await lockPrivate(), { error: null });
    setMessage(result.error ? 'Unable to complete that privacy action.' : kind === 'lock' ? 'Private items are locked.' : 'Privacy settings updated.');
    if (!result.error) { if (kind === 'set') setHasPin(true); if (kind === 'remove') setHasPin(false); setPin(''); }
  });

  return <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]"><h2 className="font-semibold text-[var(--card-foreground)]">Privacy lock</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">Casual protection for private items on a signed-in device. This is not end-to-end encryption.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Six-digit PIN<input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" type="password" className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><label className="text-sm font-medium">Unlock duration<select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value={5}>5 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option></select></label></div><div className="mt-4 flex flex-wrap gap-2">{!hasPin ? <Button onClick={() => run('set')} isLoading={pending} disabled={pin.length !== 6}>Create PIN</Button> : <><Button onClick={() => run('unlock')} isLoading={pending} disabled={pin.length !== 6}>Unlock</Button><Button variant="secondary" onClick={() => run('set')} disabled={pending || pin.length !== 6}>Change PIN</Button><Button variant="secondary" onClick={() => run('lock')} disabled={pending}>Lock now</Button><Button variant="ghost" onClick={() => run('remove')} disabled={pending || pin.length !== 6} className="text-red-600">Remove PIN</Button></>}</div>{message && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{message}</p>}</section>;
}
