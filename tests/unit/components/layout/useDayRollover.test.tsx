import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DayRollover } from '@/components/layout/useDayRollover';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const ZONE = 'Asia/Jakarta';
const MINUTE = 60_000;
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const page = (todayKey = '2026-12-25') => <DayRollover todayKey={todayKey} timeZone={ZONE} />;

beforeEach(() => {
  // 23:59 on 25 December in the profile zone.
  vi.useFakeTimers({ now: new Date('2026-12-25T16:59:00Z') });
  router.refresh.mockClear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('useDayRollover', () => {
  it('refreshes once when the profile day changes, then stays quiet on the new day', () => {
    const { rerender } = render(page());
    advance(MINUTE - 1);
    expect(router.refresh).not.toHaveBeenCalled();
    advance(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    rerender(page('2026-12-26'));
    advance(60 * MINUTE);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['focus', () => window.dispatchEvent(new Event('focus'))],
    ['visibility', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('checks on %s when the page resumes', (_name, resume) => {
    render(page());
    vi.setSystemTime(new Date('2026-12-26T00:00:00Z'));
    act(() => { resume(); });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('retries at most every ten minutes when the server keeps the same day', () => {
    render(page());
    advance(10 * MINUTE);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(router.refresh).toHaveBeenCalledTimes(1);
    advance(MINUTE);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a text field has focus', () => { const field = document.createElement('input'); document.body.append(field); field.focus(); return field; }],
    ['a dialog is open', () => { const dialog = document.createElement('div'); dialog.setAttribute('role', 'dialog'); document.body.append(dialog); return dialog; }],
    ['a timer runs or typed text is unsaved', () => { const row = document.createElement('div'); row.dataset.unsaved = 'true'; document.body.append(row); return row; }],
  ])('waits while %s', (_name, open) => {
    render(page());
    const element = open();
    advance(3 * MINUTE);
    expect(router.refresh).not.toHaveBeenCalled();
    element.remove();
    advance(MINUTE);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('waits for a connection', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(page());
    advance(3 * MINUTE);
    expect(router.refresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    advance(MINUTE);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('lets go of a URL date that was today, and keeps the rest of the URL', () => {
    window.history.replaceState(null, '', '/?date=2026-12-25&view=week');
    render(page());
    advance(MINUTE);
    expect(window.location.search).toBe('?view=week');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps a URL date the user picked', () => {
    window.history.replaceState(null, '', '/?date=2026-12-20&view=week');
    render(page());
    advance(MINUTE);
    expect(window.location.search).toBe('?date=2026-12-20&view=week');
  });

  it('lets go of the old day when another refresh brought the new one first', () => {
    window.history.replaceState(null, '', '/?date=2026-12-25');
    const { rerender } = render(page());
    vi.setSystemTime(new Date('2026-12-25T17:00:05Z'));
    rerender(page('2026-12-26'));
    expect(window.location.search).toBe('');
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // The day that just ended can now be picked and stays.
    window.history.replaceState(null, '', '/?date=2026-12-25');
    advance(5 * MINUTE);
    expect(window.location.search).toBe('?date=2026-12-25');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
