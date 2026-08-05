import { addCalendarDays, assertDateKey } from '@/lib/calendar-date';
import type { StatisticsRange, StatisticsRangePreset, StatisticsScope } from './analytics';

type SearchValue = string | string[] | undefined;

export interface StatisticsFilters {
  range: StatisticsRange;
  scope: StatisticsScope;
}

/** Parses URL-safe Statistics filters, falling back to the last 30 local days. */
export function resolveStatisticsFilters(
  searchParams: Record<string, SearchValue>,
  endDateKey: string
): StatisticsFilters {
  assertDateKey(endDateKey);
  const requestedPreset = first(searchParams.range);
  const preset: StatisticsRangePreset = requestedPreset === '7' || requestedPreset === '90' || requestedPreset === 'custom' ? requestedPreset : '30';
  const range = preset === 'custom'
    ? resolveCustomRange(first(searchParams.start), first(searchParams.end), endDateKey)
    : presetRange(preset, endDateKey);
  return { range: { ...range, preset }, scope: parseScope(first(searchParams.scope)) };
}

export function validateStatisticsScope(
  scope: StatisticsScope,
  validHabitIds: ReadonlySet<string>,
  validCategoryIds: ReadonlySet<string>
): StatisticsScope {
  if (scope.kind === 'habit' && !validHabitIds.has(scope.id)) return { kind: 'all' };
  if (scope.kind === 'category' && !validCategoryIds.has(scope.id)) return { kind: 'all' };
  return scope;
}

function presetRange(preset: Exclude<StatisticsRangePreset, 'custom'>, endDateKey: string) {
  const days = Number(preset);
  return { startDateKey: addCalendarDays(endDateKey, -(days - 1)), endDateKey };
}

function resolveCustomRange(startDateKey: string | undefined, endDateKey: string | undefined, fallbackEndDateKey: string) {
  if (!startDateKey || !endDateKey || !isDateKey(startDateKey) || !isDateKey(endDateKey) || startDateKey > endDateKey || countDays(startDateKey, endDateKey) > 366) {
    return presetRange('30', fallbackEndDateKey);
  }
  return { startDateKey, endDateKey };
}

function parseScope(value: string | undefined): StatisticsScope {
  if (!value || value === 'all') return { kind: 'all' };
  const [kind, id] = value.split(':', 2);
  if ((kind === 'habit' || kind === 'category') && id) return { kind, id };
  return { kind: 'all' };
}

function isDateKey(value: string) {
  try { assertDateKey(value); return true; } catch { return false; }
}

function countDays(startDateKey: string, endDateKey: string) {
  let count = 0;
  for (let date = startDateKey; date <= endDateKey; date = addCalendarDays(date, 1)) count += 1;
  return count;
}

function first(value: SearchValue) { return Array.isArray(value) ? value[0] : value; }
