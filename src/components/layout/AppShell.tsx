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
    return <div className="min-h-screen">{children}</div>;
  }

  return <>
    <Suspense fallback={null}><NavigationFeedback /></Suspense>
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col md:ml-0">
        <main key={pathname} className={`min-w-0 flex-1 pb-20 lg:pb-6 animate-rise-in ${pathname.startsWith('/planner') ? 'p-2 sm:p-3' : 'p-4 md:p-6'}`}>{children}</main>
      </div>
    </div>
    <BottomNav />
  </>;
}
