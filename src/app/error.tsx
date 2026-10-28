'use client';

import { Button } from '@/components/ui';

// Fallback for any route without its own error boundary (Home, Habits, Stats, …). Planner keeps its own.
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div role="alert" className="mx-auto mt-12 max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-center"><h1 className="text-xl font-semibold">This page could not load</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Your data is unchanged. Check your connection and try again.</p><Button className="mt-5" onClick={reset}>Try again</Button></div>;
}
