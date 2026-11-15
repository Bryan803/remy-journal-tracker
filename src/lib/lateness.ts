// Pure date-key arithmetic. This file exists twice, byte-for-byte: src/lib/lateness.ts (app) and
// supabase/functions/_shared/lateness.ts (Deno edge). Edit both together (asserted in tests/unit/lib/lateness.test.ts). No imports.

/**
 * Whole calendar days from occurrenceDateKey to todayKey (YYYY-MM-DD); never negative.
 * Break days (YYYY-MM-DD) in (occurrenceDateKey, todayKey] do not count.
 */
export function daysLate(occurrenceDateKey: string, todayKey: string, breakDays?: ReadonlySet<string>): number {
  let days = Math.round((Date.parse(`${todayKey}T00:00:00.000Z`) - Date.parse(`${occurrenceDateKey}T00:00:00.000Z`)) / 86_400_000);
  if (breakDays) for (const dateKey of breakDays) if (dateKey > occurrenceDateKey && dateKey <= todayKey) days -= 1;
  return days > 0 ? days : 0;
}

export function formatLateBody(days: number): string {
  return days === 1 ? 'Late 1 day' : `Late ${days} days`;
}

/**
 * First missed day of the current undone run: walks scheduled dates (<= todayKey) backwards to the last done one.
 * Today undone is not late yet; today done means caught up (null).
 */
export function firstMissedDateKey(scheduledDateKeys: readonly string[], doneDateKeys: ReadonlySet<string>, todayKey: string): string | null {
  const past = scheduledDateKeys.filter((dateKey) => dateKey <= todayKey).sort().reverse();
  let firstMissed: string | null = null;
  for (const dateKey of past) {
    const done = doneDateKeys.has(dateKey);
    if (dateKey === todayKey) {
      if (done) return null;
      continue;
    }
    if (done) break;
    firstMissed = dateKey;
  }
  return firstMissed;
}
