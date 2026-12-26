'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { lockPrivate } from '@/actions/privacy';
import { disablePush } from '@/lib/push/client';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui';

const STEP_LIMIT_MS = 3000;
const withinLimit = <T,>(step: Promise<T>) =>
  Promise.race([step, new Promise<null>((resolve) => { setTimeout(() => resolve(null), STEP_LIMIT_MS); })]);

/** Drops the session cookies @supabase/ssr keeps in this browser. */
function forgetSession() {
  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.split('=')[0];
    if (name.startsWith('sb-')) document.cookie = `${name}=; Max-Age=0; path=/`;
  }
}

export function SignOutButton() {
  const router = useRouter();

  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    // Both need the session, but neither may keep someone signed in.
    await withinLimit(Promise.allSettled([lockPrivate(), disablePush()]));
    // Offline with an expired token, Supabase gives up and keeps the session.
    const result = await withinLimit(createClient().auth.signOut()).catch(() => null);
    if (!result || result.error) forgetSession();
    router.replace('/login');
    router.refresh();
  };

  return <Button type="button" variant="secondary" onClick={signOut} isLoading={signingOut}>Sign out</Button>;
}
