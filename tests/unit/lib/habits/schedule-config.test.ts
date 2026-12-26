import { describe, expect, it } from 'vitest';
import { scheduleConfigProblem } from '@/lib/habits/schedule-rules';

describe('scheduleConfigProblem', () => {
  it.each([
    ['daily', {}],
    ['daily', null],
    ['specific_days', { days: [0, 6] }],
    ['specific_days', { days: [] }],
    ['times_per_week', { times: 3 }],
    ['every_x_days', { interval: 2, start_date: '2028-02-29' }],
  ] as const)('accepts %s %j', (type, config) => expect(scheduleConfigProblem(type, config)).toBeNull());

  it.each([
    ['specific_days', { days: 42 }],
    ['specific_days', { days: [1.5] }],
    ['specific_days', undefined],
    ['times_per_week', { times: 0 }],
    ['every_x_days', { interval: 0, start_date: '2026-01-31' }],
    ['every_x_days', { interval: 1, start_date: 'not-a-date' }],
    ['every_x_days', { interval: 1, start_date: '2026-02-30' }],
    ['every_x_days', { interval: 1 }],
  ] as const)('rejects %s %j', (type, config) => expect(scheduleConfigProblem(type, config)).toMatch(type === 'specific_days' ? /days/ : type));
});
