export default function SettingsLoading() {
  return (
    <div className="mx-auto max-w-3xl animate-pulse px-1 py-3 sm:px-2 sm:py-6">
      <div className="mb-8 h-8 w-28 rounded-xl bg-[var(--secondary)]" />
      <div className="space-y-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-20 rounded-2xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
    </div>
  );
}
