/**
 * A write whose server action skipped revalidation (so the page it ran on is not re-rendered in the action response)
 * leaves the client router cache holding pages from before the write. Once the user has navigated since the write was
 * sent, the page they are on refreshes once, which also drops every other cached page, so each view is fresh when
 * navigated to.
 */
let navigation = 0;
let pendingSentAt: number | null = null;
let version = 0;
const listeners = new Set<() => void>();

/** Navigations seen so far; pass the value read when a write is sent to deferViewRefresh. */
export const currentNavigation = () => navigation;

/** Counts a client navigation (a pathname change). */
export function noteNavigation() {
  navigation += 1;
}

/** Records a saved write, sent at navigation `sentAt`, whose views still need refreshing. */
export function deferViewRefresh(sentAt: number) {
  pendingSentAt = pendingSentAt === null ? sentAt : Math.min(pendingSentAt, sentAt);
  version += 1;
  listeners.forEach((listener) => listener());
}

/** True (once) when a pending refresh is due: the user has navigated since the write was sent. */
export function takeDeferredViewRefresh() {
  if (pendingSentAt === null || pendingSentAt === navigation) return false;
  pendingSentAt = null;
  return true;
}

export function subscribeDeferredViewRefresh(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const getDeferredViewRefreshVersion = () => version;
