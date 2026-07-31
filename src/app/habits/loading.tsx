export default function HabitsLoading() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 animate-pulse">
      <div className="flex items-center justify-between mb-8">
        <div className="h-8 w-36 rounded bg-gray-200 dark:bg-gray-800" />
        <div className="h-10 w-28 rounded-lg bg-gray-200 dark:bg-gray-800" />
      </div>
      <div className="space-y-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-20 rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
          />
        ))}
      </div>
    </div>
  );
}
