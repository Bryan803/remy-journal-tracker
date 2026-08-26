import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function encryptionKey() {
  const encoded = process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new Error('Calendar token encryption is not configured.');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('CALENDAR_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  return key;
}

export function calendarTokenEncryptionConfigured() {
  const encoded = process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
  return Boolean(encoded && Buffer.from(encoded, 'base64').length === 32);
}

/** AES-256-GCM envelope for OAuth credentials stored in Postgres. */
export function encryptCalendarToken(value: string) {
  if (!value) throw new Error('Cannot encrypt an empty calendar token.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptCalendarToken(envelope: string) {
  const [version, ivValue, tagValue, ciphertextValue, extra] = envelope.split('.');
  if (version !== VERSION || !ivValue || !tagValue || !ciphertextValue || extra) throw new Error('Stored calendar credential is invalid.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivValue, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertextValue, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Stored calendar credential could not be decrypted.');
  }
}
