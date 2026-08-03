export default function StatsLoading() {
  return (
    <div className="mx-auto max-w-5xl animate-pulse px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8 h-8 w-32 rounded-xl bg-[var(--secondary)]" />
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-28 rounded-3xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
      <div className="h-72 rounded-3xl border border-[var(--border)] bg-[var(--card)]" />
    </div>
  );
}
