import { createClient } from '@/lib/supabase/server';

/** Server client and the verified user; `user` is null when signed out or the auth read failed. */
export async function getUserClient() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : user };
}

/** Server client and the verified subject from the session claims; `userId` is undefined when signed out or the read failed. */
export async function getClaimsClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase, userId: error ? undefined : claims?.claims.sub };
}

/** As getClaimsClient, but throws 'Unauthorized' without a verified subject. */
export async function requireClaimsClient() {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) throw new Error('Unauthorized');
  return { supabase, userId };
}
