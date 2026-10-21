'use server';

import { createClient } from '@/lib/supabase/server';

/** The browser PushSubscription.toJSON() shape we accept. */
interface PushSubscriptionJson {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
}

export async function savePushSubscription(sub: PushSubscriptionJson) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: new Error('Unauthorized') };

  // Trust boundary: validate the subscription shape before persisting.
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (typeof endpoint !== 'string' || !endpoint || typeof p256dh !== 'string' || !p256dh || typeof auth !== 'string' || !auth) {
    return { error: new Error('Invalid push subscription') };
  }

  const { error } = await (supabase as any)
    .from('push_subscriptions')
    .upsert(
      { user_id: user.id, endpoint, p256dh, auth, user_agent: null, last_used_at: new Date().toISOString() },
      { onConflict: 'user_id,endpoint' },
    );

  return { error };
}

export async function deletePushSubscription(endpoint: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: new Error('Unauthorized') };
  if (typeof endpoint !== 'string' || !endpoint) return { error: new Error('Invalid endpoint') };

  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.id)
    .eq('endpoint', endpoint);

  return { error };
}
