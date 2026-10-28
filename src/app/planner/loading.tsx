export default function PlannerLoading() {
  return <div className="mx-auto w-full max-w-[112rem] py-1 sm:py-3" aria-label="Loading planner">
    {/* One-row header: title, date nav, view toggle, actions. */}
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
      <div className="h-8 w-28 animate-pulse rounded-lg bg-[var(--secondary)]" />
      <div className="h-11 w-36 animate-pulse rounded-xl bg-[var(--secondary)]" />
      <div className="h-11 w-20 animate-pulse rounded-xl bg-[var(--secondary)]" />
      <div className="ml-auto flex items-center gap-2">
        <div className="h-11 w-11 animate-pulse rounded-xl bg-[var(--secondary)]" />
        <div className="h-11 w-32 animate-pulse rounded-xl bg-[var(--secondary)]" />
      </div>
    </div>
    {/* Mobile tray button + day strip stand-ins, hidden on desktop. */}
    <div className="mb-3 h-11 animate-pulse rounded-xl bg-[var(--secondary)] xl:hidden" />
    {/* Rail + timeline grid matching the real layout. */}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="hidden space-y-3 xl:block">
        <div className="h-40 animate-pulse rounded-2xl bg-[var(--secondary)]" />
        <div className="h-56 animate-pulse rounded-2xl bg-[var(--secondary)]" />
      </div>
      <div className="h-[65vh] animate-pulse rounded-2xl bg-[var(--secondary)]" />
    </div>
  </div>;
}
