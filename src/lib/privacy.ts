import { cookies } from 'next/headers';

export const PRIVACY_UNLOCK_COOKIE = 'remy-private-until';
export async function isPrivacyUnlocked() { try { const value = (await cookies()).get(PRIVACY_UNLOCK_COOKIE)?.value; return Boolean(value && Number(value) > Date.now()); } catch { return false; } }
