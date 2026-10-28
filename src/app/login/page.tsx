'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const google = async () => {
    setPending(true);
    const { error } = await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) setMessage('Google sign-in could not be started. Please try again.');
    setPending(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setMessage('');
    const supabase = createClient();
    const result = mode === 'signin'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });

    if (result.error) setMessage('We could not complete that request. Check your details and try again.');
    else if (mode === 'signup' && !result.data.session) setMessage('Check your email to verify your new account.');
    else { router.push('/'); router.refresh(); }
    setPending(false);
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(circle_at_top_right,var(--ambient-glow),transparent_30rem),var(--background)] p-5">
      <section className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--card)] p-7 shadow-[0_24px_65px_rgb(45_72_59_/_0.16)] sm:p-9">
        <h1 className="text-4xl font-semibold tracking-tight">re;my</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">A gentle home for habits, notes, and the moments you want to keep.</p>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <label className="block text-sm font-medium">Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="mt-1.5 min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /></label>
          <label className="block text-sm font-medium">Password<span className="relative mt-1.5 block"><input type={showPassword ? 'text' : 'password'} required minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 pr-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" /><button type="button" onClick={() => setShowPassword((shown) => !shown)} className="absolute inset-y-0 right-1 my-auto min-h-10 rounded-lg px-3 text-xs font-semibold text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]">{showPassword ? 'Hide' : 'Show'}</button></span></label>
          <Button type="submit" fullWidth isLoading={pending}>{mode === 'signin' ? 'Sign in' : 'Create account'}</Button>
        </form>
        {message && <p role="status" className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--secondary)] px-3 py-2.5 text-sm text-[var(--secondary-foreground)]">{message}</p>}
        <div className="my-6 flex items-center gap-3 text-xs text-[var(--muted-foreground)]"><span className="h-px flex-1 bg-[var(--border)]" />or<span className="h-px flex-1 bg-[var(--border)]" /></div>
        <Button type="button" variant="secondary" fullWidth onClick={google} disabled={pending}>Continue with Google</Button>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm"><button onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage(''); }} className="min-h-11 rounded-lg font-medium text-[var(--primary)] hover:text-[var(--primary-hover)]">{mode === 'signin' ? 'Create an account' : 'Already have an account?'}</button>{mode === 'signin' && <Link href="/forgot-password" className="inline-flex min-h-11 items-center rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)]">Forgot password?</Link>}</div>
      </section>
    </main>
  );
}
