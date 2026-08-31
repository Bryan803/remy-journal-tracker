export default function AppLoading() {
  return (
    <div
      className="mx-auto max-w-5xl animate-pulse px-1 py-3 sm:px-2 sm:py-6"
      role="status"
      aria-label="Loading page"
    >
      <div className="mb-8 space-y-3">
        <div className="h-4 w-24 rounded-full bg-[var(--secondary)]" />
        <div className="h-9 w-44 rounded-xl bg-[var(--secondary)]" />
        <div className="h-4 w-72 max-w-full rounded-full bg-[var(--secondary)]" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-32 rounded-2xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
      <span className="sr-only">Loading the selected page…</span>
    </div>
  );
}
