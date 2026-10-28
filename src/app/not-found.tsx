import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-[70dvh] place-items-center px-5 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary)] shadow-sm">
          <span className="text-lg font-bold tracking-[-0.04em] text-[var(--primary-foreground)]">re;</span>
        </div>
        <p className="mt-6 text-sm font-medium tabular-nums text-[var(--muted-foreground)]">404</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--foreground)]">This page wandered off</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
          The page you were looking for isn&apos;t here. It may have moved, or the link was mistyped.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2 focus:ring-offset-[var(--background)]"
        >
          Back to Home
        </Link>
      </div>
    </main>
  );
}
