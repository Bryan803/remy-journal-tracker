import { describe, expect, it } from 'vitest';
import {
  clockTimeToMinutes,
  describeTimeAgainstTarget,
} from '@/lib/habits/time';

describe('clock-time habit helpers', () => {
  it('parses valid database and form time values', () => {
    expect(clockTimeToMinutes('06:45')).toBe(405);
    expect(clockTimeToMinutes('23:15:00')).toBe(1395);
    expect(clockTimeToMinutes('25:00')).toBeNull();
  });

  it('describes completion relative to the target', () => {
    expect(describeTimeAgainstTarget('06:45', '07:00')).toBe(
      '15 min before target'
    );
    expect(describeTimeAgainstTarget('07:10', '07:00')).toBe(
      '10 min after target'
    );
    expect(describeTimeAgainstTarget('07:00', '07:00')).toBe(
      'right on target'
    );
  });
});
