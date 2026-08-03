'use client';

import Link from 'next/link';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    const { error } = await createClient().auth.updateUser({ password });
    setMessage(error ? 'Unable to update your password. Please request a new recovery link.' : 'Password updated. You can now sign in.');
    setPending(false);
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(circle_at_top_right,var(--ambient-glow),transparent_30rem),var(--background)] p-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--card)] p-7 shadow-[0_24px_65px_rgb(45_72_59_/_0.16)] sm:p-9">
        <p className="text-sm font-medium text-[var(--accent)]">Almost there</p>
        <h1 className="mt-1 text-3xl font-semibold">Choose a new password</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">Use at least six characters and choose something you don’t reuse elsewhere.</p>
        <label className="mt-6 block text-sm font-medium">New password<span className="relative mt-1.5 block"><input type={showPassword ? 'text' : 'password'} required minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" className="min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 pr-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><button type="button" onClick={() => setShowPassword((shown) => !shown)} className="absolute inset-y-0 right-1 my-auto min-h-10 rounded-lg px-3 text-xs font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]">{showPassword ? 'Hide' : 'Show'}</button></span></label>
        <Button type="submit" fullWidth isLoading={pending} className="mt-4">Update password</Button>
        {message && <p role="status" className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-3 py-2.5 text-sm">{message}</p>}
        <Link href="/login" className="mt-5 inline-flex min-h-11 items-center rounded-lg text-sm font-medium text-[var(--primary)] hover:text-[var(--primary-hover)]">← Back to sign in</Link>
      </form>
    </main>
  );
}
