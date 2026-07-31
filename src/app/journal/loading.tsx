export default function JournalLoading() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 animate-pulse">
      <div className="flex items-center justify-between mb-8">
        <div className="h-8 w-28 rounded-xl bg-[var(--secondary)]" />
        <div className="h-10 w-28 rounded-xl bg-[var(--secondary)]" />
      </div>
      <div className="space-y-4">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-28 rounded-2xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
    </div>
  );
}
