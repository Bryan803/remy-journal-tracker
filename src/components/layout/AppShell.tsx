'use client';

import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { NavigationFeedback } from './NavigationFeedback';

const publicRoutes = new Set(['/login', '/forgot-password', '/reset-password']);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicRoute = publicRoutes.has(pathname) || pathname.startsWith('/auth/');

  if (isPublicRoute) {
    return <div className="min-h-dvh">{children}</div>;
  }

  return <>
    <Suspense fallback={null}><NavigationFeedback /></Suspense>
    <div className="flex min-h-dvh">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col md:ml-0">
        {/* Bottom padding clears the BottomNav (taller by the home-indicator inset under viewport-fit=cover)
            until lg. The other sides are set per axis: an all-sides `md:p-*` would override it from md. */}
        <main key={pathname} className={`min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-6 animate-rise-in ${pathname.startsWith('/planner') ? 'px-2 pt-2 sm:px-3 sm:pt-3' : 'px-4 pt-4 md:px-6 md:pt-6'}`}>{children}</main>
      </div>
    </div>
    <BottomNav />
  </>;
}
