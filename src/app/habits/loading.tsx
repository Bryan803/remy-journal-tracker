export default function HabitsLoading() {
  return (
    <div className="mx-auto max-w-5xl animate-pulse px-1 py-3 sm:px-2 sm:py-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h-8 w-40 rounded-xl bg-[var(--secondary)]" />
        <div className="h-4 w-16 rounded bg-[var(--secondary)]" />
        <div className="ml-auto h-11 w-28 rounded-xl bg-[var(--secondary)]" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="h-11 w-24 rounded-full bg-[var(--secondary)]" />
        ))}
      </div>
      <div className="mt-4 h-16 rounded-2xl border border-[var(--border)] bg-[var(--card)]" />
      <div className="mt-4 space-y-5">
        {[1, 2].map((group) => (
          <div
            key={group}
            className="h-44 rounded-2xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
    </div>
  );
}
