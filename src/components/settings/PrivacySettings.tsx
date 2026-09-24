'use client';

import { Select } from '@/components/ui/Select';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { lockPrivate, removePrivacyPin, setPrivacyPin, unlockPrivate } from '@/actions/privacy';
import { Button } from '@/components/ui';

export function PrivacySettings({ hasPin: initialHasPin, duration }: { hasPin: boolean; duration: number }) {
  const [hasPin, setHasPin] = useState(initialHasPin);
  const [pin, setPin] = useState('');
  const [minutes, setMinutes] = useState(duration);
  const [message, setMessage] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (kind: 'set' | 'unlock' | 'remove' | 'lock') => start(async () => {
    const result = kind === 'set' ? await setPrivacyPin(pin, minutes) : kind === 'unlock' ? await unlockPrivate(pin) : kind === 'remove' ? await removePrivacyPin(pin) : (await lockPrivate(), { error: null });
    setMessage(result.error ? (kind === 'unlock' ? 'That PIN did not unlock Private. Try again or replace a forgotten PIN.' : 'Unable to complete that privacy action.') : kind === 'lock' ? 'Private items are locked.' : kind === 'unlock' ? 'Private is unlocked on this device.' : kind === 'set' ? (recovering ? 'Your forgotten PIN was replaced and Private is unlocked.' : 'Your PIN is ready and Private is unlocked.') : 'Privacy PIN removed.');
    if (!result.error) { if (kind === 'set') { setHasPin(true); setRecovering(false); } if (kind === 'remove') setHasPin(false); setPin(''); router.refresh(); }
  });

  return <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_8px_24px_rgb(48_61_52_/_0.05)]"><h2 className="font-semibold text-[var(--card-foreground)]">{!hasPin ? 'Set up the privacy lock' : recovering ? 'Replace your forgotten PIN' : 'Privacy lock'}</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">{recovering ? 'Because this is casual protection inside your signed-in account, you can replace the forgotten PIN with a new one.' : 'Casual protection for private items on a signed-in device. This is not end-to-end encryption.'}</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">{!hasPin || recovering ? 'New six-digit PIN' : 'Six-digit PIN'}<input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" type="password" aria-describedby={recovering ? 'pin-recovery-note' : undefined} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label><label className="text-sm font-medium">Unlock duration<Select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><option value={5}>5 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option></Select></label></div>{recovering && <p id="pin-recovery-note" className="mt-3 rounded-xl border border-[#d8c38c] bg-[#fbf3de] px-3 py-2.5 text-sm text-[#654f22] dark:border-[#74643b] dark:bg-[#403824] dark:text-[#f1dfad]">Enter a new PIN above. The old PIN will stop working as soon as you replace it.</p>}<div className="mt-4 flex flex-wrap gap-2">{!hasPin ? <Button onClick={() => run('set')} isLoading={pending} disabled={pin.length !== 6}>Create PIN and unlock</Button> : recovering ? <><Button onClick={() => run('set')} isLoading={pending} disabled={pin.length !== 6}>Replace PIN and unlock</Button><Button variant="ghost" onClick={() => { setRecovering(false); setPin(''); }} disabled={pending}>Cancel</Button></> : <><Button onClick={() => run('unlock')} isLoading={pending} disabled={pin.length !== 6}>Unlock</Button><Button variant="secondary" onClick={() => run('set')} disabled={pending || pin.length !== 6}>Change PIN</Button><Button variant="secondary" onClick={() => run('lock')} disabled={pending}>Lock now</Button><Button variant="ghost" onClick={() => { setRecovering(true); setPin(''); setMessage(''); }} disabled={pending}>Forgot PIN?</Button><Button variant="ghost" onClick={() => run('remove')} disabled={pending || pin.length !== 6} className="text-red-600">Remove PIN</Button></>}</div>{message && <p role="status" className="mt-3 text-sm text-[var(--muted-foreground)]">{message}</p>}</section>;
}
