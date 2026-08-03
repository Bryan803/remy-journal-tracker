export default function JournalLoading() {
  return (
    <div className="mx-auto max-w-5xl animate-pulse px-1 py-3 sm:px-2 sm:py-6">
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
