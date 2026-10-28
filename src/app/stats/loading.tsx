export default function StatsLoading() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-6 h-56 rounded-3xl bg-[var(--hero)] opacity-80" />
      <div className="mb-8 grid gap-6 lg:grid-cols-[1.6fr_1fr_1fr]">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-64 rounded-3xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {[1, 2].map((item) => (
          <div
            key={item}
            className="h-72 rounded-3xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
    </div>
  );
}
