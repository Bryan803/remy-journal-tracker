import { afterEach, describe, expect, it } from 'vitest';
import { decryptCalendarToken, encryptCalendarToken } from '@/lib/planner/integrations/crypto';

const previousKey = process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;

afterEach(() => {
  if (previousKey === undefined) delete process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
  else process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = previousKey;
});

describe('calendar token encryption', () => {
  it('round-trips OAuth tokens without storing plaintext', () => {
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    const encrypted = encryptCalendarToken('refresh-token-secret');
    expect(encrypted).toMatch(/^v1\./);
    expect(encrypted).not.toContain('refresh-token-secret');
    expect(decryptCalendarToken(encrypted)).toBe('refresh-token-secret');
  });

  it('rejects tampered ciphertext and invalid keys', () => {
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString('base64');
    const encrypted = encryptCalendarToken('access-token');
    expect(() => decryptCalendarToken(`${encrypted.slice(0, -1)}x`)).toThrow(/could not be decrypted/);
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(12).toString('base64');
    expect(() => encryptCalendarToken('access-token')).toThrow(/32-byte key/);
  });
});
