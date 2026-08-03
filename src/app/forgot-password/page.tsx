'use client';

import Link from 'next/link';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSent(true);
    setPending(false);
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(circle_at_top_right,var(--ambient-glow),transparent_30rem),var(--background)] p-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--card)] p-7 shadow-[0_24px_65px_rgb(45_72_59_/_0.16)] sm:p-9">
        <p className="text-sm font-medium text-[var(--accent)]">Account recovery</p>
        <h1 className="mt-1 text-3xl font-semibold">Reset your password</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">Enter your email and we’ll send a recovery link.</p>
        <label className="mt-6 block text-sm font-medium">Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="mt-1.5 min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" placeholder="you@example.com" /></label>
        <Button type="submit" fullWidth isLoading={pending} className="mt-4">Send recovery link</Button>
        {sent && <p role="status" className="mt-4 rounded-xl bg-[var(--success-soft)] px-3 py-2.5 text-sm text-[var(--success)]">If that account exists, a recovery email is on its way.</p>}
        <Link href="/login" className="mt-5 inline-flex min-h-11 items-center rounded-lg text-sm font-medium text-[var(--primary)] hover:text-[var(--primary-hover)]">← Back to sign in</Link>
      </form>
    </main>
  );
}
