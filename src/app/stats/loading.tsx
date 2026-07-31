export default function StatsLoading() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-8 animate-pulse">
      <div className="mb-8 h-8 w-32 rounded bg-gray-200 dark:bg-gray-800" />
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-28 rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
          />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800" />
    </div>
  );
}
