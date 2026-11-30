import { getCurrentUserClaims } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

async function SettingsLayout({ children }: { children: ReactNode }) {
  const { data: claims } = await getCurrentUserClaims();
  if (!claims?.claims.sub) redirect('/login');
  return children;
}

export default withServerTimingPage('layout:/settings', SettingsLayout);
