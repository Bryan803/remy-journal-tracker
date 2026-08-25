import 'server-only';
import { randomInt } from 'node:crypto';

export function pickRandomItem<T>(items: readonly T[]): T | null {
  return items.length === 0 ? null : items[randomInt(items.length)];
}
