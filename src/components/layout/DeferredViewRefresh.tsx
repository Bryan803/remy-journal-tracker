'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getDeferredViewRefreshVersion, noteNavigation, subscribeDeferredViewRefresh, takeDeferredViewRefresh } from '@/lib/deferred-view-refresh';

/** Counts navigations and refreshes the current page when a deferred write is due (see deferViewRefresh). */
export function DeferredViewRefresh() {
  const pathname = usePathname();
  const router = useRouter();
  const version = useSyncExternalStore(subscribeDeferredViewRefresh, getDeferredViewRefreshVersion, () => 0);
  const seenPathname = useRef(pathname);
  useEffect(() => {
    if (seenPathname.current !== pathname) {
      seenPathname.current = pathname;
      noteNavigation();
    }
    if (takeDeferredViewRefresh()) router.refresh();
  }, [pathname, router, version]);
  return null;
}
