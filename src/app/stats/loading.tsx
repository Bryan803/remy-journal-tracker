export default function StatsLoading() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-8 animate-pulse">
      <div className="mb-8 h-8 w-32 rounded-xl bg-[var(--secondary)]" />
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-28 rounded-2xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
      <div className="h-72 rounded-2xl border border-[var(--border)] bg-[var(--card)]" />
    </div>
  );
}
