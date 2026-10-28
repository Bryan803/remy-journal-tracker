export default function AppLoading() {
  return (
    <div
      className="mx-auto w-full max-w-6xl animate-pulse px-1 py-3 sm:px-2 sm:py-6"
      role="status"
      aria-label="Loading page"
    >
      {/* Hero quote card */}
      <div className="rounded-3xl bg-[var(--secondary)] px-6 py-6 sm:px-8">
        <div className="h-3 w-40 rounded-full bg-[var(--card)]/70" />
        <div className="mt-4 h-6 w-4/5 rounded-xl bg-[var(--card)]/70" />
        <div className="mt-2 h-6 w-2/3 rounded-xl bg-[var(--card)]/70" />
        <div className="mt-4 h-3 w-28 rounded-full bg-[var(--card)]/70" />
      </div>

      {/* Below xl: stacked habits card. xl: habits left, tasks + calendar right. */}
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(22rem,1fr)]">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center justify-between">
            <div className="h-5 w-32 rounded-lg bg-[var(--secondary)]" />
            <div className="h-6 w-12 rounded-full bg-[var(--secondary)]" />
          </div>
          <div className="mt-4 space-y-4">
            {[1, 2, 3].map((group) => (
              <div key={group} className="border-t border-[var(--border)] pt-4 first:border-t-0 first:pt-0">
                <div className="h-4 w-24 rounded-full bg-[var(--secondary)]" />
                <div className="mt-3 space-y-2">
                  <div className="h-12 rounded-xl bg-[var(--secondary)]" />
                  <div className="h-12 rounded-xl bg-[var(--secondary)]" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-6">
          <div className="h-48 rounded-2xl border border-[var(--border)] bg-[var(--card)]" />
          <div className="h-72 rounded-2xl border border-[var(--border)] bg-[var(--card)]" />
        </div>
      </div>
      <span className="sr-only">Loading the selected page…</span>
    </div>
  );
}
