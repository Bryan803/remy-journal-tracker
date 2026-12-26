import { cookies } from 'next/headers';
import { getCurrentUserClaims } from '@/lib/auth/current';

/** One unlock per account: another account in the same browser must enter its own PIN. */
export const privacyUnlockCookie = (userId: string) => `remy-private-until-${userId}`;

export async function isPrivacyUnlocked() {
  try {
    const { data } = await getCurrentUserClaims();
    const userId = data?.claims.sub;
    if (!userId) return false;
    const value = (await cookies()).get(privacyUnlockCookie(userId))?.value;
    return Boolean(value && Number(value) > Date.now());
  } catch {
    return false;
  }
}
