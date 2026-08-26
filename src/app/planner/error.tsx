'use client';

import { Button } from '@/components/ui';

export default function PlannerError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-center"><h1 className="text-xl font-semibold">The planner could not load</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">Your data is unchanged. Try the bounded week request again.</p><Button className="mt-5" onClick={reset}>Try again</Button></div>;
}
