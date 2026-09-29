/**
 * Comma-tolerant decimal parsing for number inputs (habit counts, one-day track tasks).
 *
 * Rules:
 * - Trim surrounding whitespace.
 * - A single comma is treated as a decimal point (`2,5` → 2.5), matching iPhone keyboards where a
 *   comma is the decimal separator. `2,500` therefore means 2.5, NOT 2500.
 * - Reject input with more than one separator (mixing `.` and `,`, or repeated separators) and any
 *   non-numeric input.
 * - Round the result to 2 decimal places.
 */
export function parseDecimalInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // A lone sign or separator is not a number.
  if (/^[+-]?[.,]?$/.test(trimmed)) return null;

  // Reject anything other than an optional sign, digits, and at most one separator.
  const separators = (trimmed.match(/[.,]/g) ?? []).length;
  if (separators > 1) return null;
  if (!/^[+-]?[0-9]*[.,]?[0-9]*$/.test(trimmed)) return null;

  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;

  return Math.round(parsed * 100) / 100;
}

/**
 * Formats a number for display, dropping trailing zeros (`1.5`, `2`, `0.25`).
 */
export function formatDecimal(value: number): string {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 100) / 100;
  // Number's own string form already drops trailing zeros after rounding.
  return String(rounded);
}
