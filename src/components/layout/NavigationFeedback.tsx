'use client';

import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

export function NavigationFeedback() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [targetLocation, setTargetLocation] = useState<string | null>(null);
  const locationKey = `${pathname}?${searchParams.toString()}`;
  const navigating = targetLocation !== null && targetLocation !== locationKey;

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank' || anchor.origin !== window.location.origin) return;
      const targetUrl = new URL(anchor.href);
      const target = `${targetUrl.pathname}?${targetUrl.searchParams.toString()}`;
      const current = `${window.location.pathname}?${new URLSearchParams(window.location.search).toString()}`;
      if (target !== current) {
        setTargetLocation(target);
        window.setTimeout(() => setTargetLocation((active) => active === target ? null : active), 10_000);
      }
    };
    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, []);

  return navigating ? <>
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[200] h-1 overflow-hidden bg-[var(--primary-soft)]" aria-hidden="true"><span className="navigation-progress block h-full w-1/2 rounded-full bg-[var(--primary)]" /></div>
    <span className="sr-only" role="status">Opening page…</span>
  </> : null;
}
