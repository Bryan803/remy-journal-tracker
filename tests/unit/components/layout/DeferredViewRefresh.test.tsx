import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeferredViewRefresh } from '@/components/layout/DeferredViewRefresh';
import { currentNavigation, deferViewRefresh, noteNavigation, takeDeferredViewRefresh } from '@/lib/deferred-view-refresh';

const nav = vi.hoisted(() => ({ pathname: '/', refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useRouter: () => ({ refresh: nav.refresh }) }));

beforeEach(() => {
  nav.pathname = '/';
  nav.refresh.mockClear();
  noteNavigation();
  takeDeferredViewRefresh();
});

const go = (pathname: string, rerender: (ui: React.ReactElement) => void) => {
  nav.pathname = pathname;
  rerender(<DeferredViewRefresh />);
};

describe('deferred view refresh', () => {
  it('does nothing while the writing page stays open, then refreshes once on the next page', () => {
    const { rerender } = render(<DeferredViewRefresh />);
    act(() => deferViewRefresh(currentNavigation()));
    expect(nav.refresh).not.toHaveBeenCalled();
    go('/habits', rerender);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    go('/stats', rerender);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('refreshes right away when a write sent before navigating lands afterwards', () => {
    const { rerender } = render(<DeferredViewRefresh />);
    const sentAt = currentNavigation();
    go('/habits', rerender);
    expect(nav.refresh).not.toHaveBeenCalled();
    act(() => deferViewRefresh(sentAt));
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('refreshes the writing page too once the user has left and come back before the write landed', () => {
    const { rerender } = render(<DeferredViewRefresh />);
    const sentAt = currentNavigation();
    go('/habits', rerender);
    go('/', rerender);
    act(() => deferViewRefresh(sentAt));
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('hands out a pending refresh only once', () => {
    deferViewRefresh(currentNavigation());
    expect(takeDeferredViewRefresh()).toBe(false);
    noteNavigation();
    expect(takeDeferredViewRefresh()).toBe(true);
    expect(takeDeferredViewRefresh()).toBe(false);
  });
});
