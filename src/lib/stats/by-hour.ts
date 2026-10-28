/**
 * "Typical day" aggregation: counts completed habit entries by the local hour
 * (0–23) at which they were marked complete, converted to the profile time zone.
 * Pure and side-effect free so it can be unit tested without a DOM or network.
 */

export interface CompletionByHourInput {
  /** ISO timestamp of when the entry was marked complete, if any. */
  completed_at?: string | null;
  /** Whether the entry counts as completed. */
  completed: boolean;
}

/**
 * Returns a 24-element array where index `h` is the number of completed entries
 * whose `completed_at`, read in `timeZone`, falls in hour `h`. Entries that are
 * not completed or lack a valid timestamp are ignored.
 */
export function completionsByHour(
  completions: readonly CompletionByHourInput[],
  timeZone: string,
): number[] {
  const hours = new Array<number>(24).fill(0);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  });

  for (const completion of completions) {
    if (!completion.completed) continue;
    const timestamp = completion.completed_at;
    if (!timestamp) continue;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) continue;
    const part = formatter.formatToParts(date).find((item) => item.type === 'hour')?.value;
    if (part === undefined) continue;
    // Intl may emit "24" for midnight under hour12:false; normalise to 0–23.
    const hour = Number(part) % 24;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    hours[hour] += 1;
  }

  return hours;
}
