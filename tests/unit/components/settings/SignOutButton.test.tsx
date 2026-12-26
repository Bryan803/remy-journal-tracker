import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignOutButton } from '@/components/settings/SignOutButton';

const mocks = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), signOut: vi.fn(), lockPrivate: vi.fn(), disablePush: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: mocks.signOut } }) }));
vi.mock('@/actions/privacy', () => ({ lockPrivate: mocks.lockPrivate }));
vi.mock('@/lib/push/client', () => ({ disablePush: mocks.disablePush }));

const click = () => fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.lockPrivate.mockResolvedValue(undefined);
  mocks.disablePush.mockResolvedValue(undefined);
  render(<SignOutButton />);
});
afterEach(() => vi.useRealTimers());

describe('SignOutButton', () => {
  it('locks Private and turns push off while still signed in', async () => {
    let finishPush = () => {};
    mocks.disablePush.mockReturnValue(new Promise<void>((resolve) => { finishPush = resolve; }));
    click();
    expect(mocks.lockPrivate).toHaveBeenCalled();
    expect(mocks.disablePush).toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();

    await act(async () => finishPush());
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it('still signs out when locking and turning push off fail', async () => {
    mocks.lockPrivate.mockRejectedValue(new Error('offline'));
    mocks.disablePush.mockRejectedValue(new Error('offline'));
    click();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it.each([
    ['fails', () => mocks.signOut.mockResolvedValue({ error: new Error('offline') })],
    ['breaks', () => mocks.signOut.mockRejectedValue(new Error('offline'))],
    ['never answers', () => mocks.signOut.mockReturnValue(new Promise(() => {}))],
  ])('drops the session from this browser when Supabase %s', async (_name, prepare) => {
    vi.useFakeTimers();
    prepare();
    document.cookie = 'sb-project-auth-token.0=secret; path=/';
    document.cookie = 'theme=dark; path=/';
    click();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(document.cookie).toBe('theme=dark');
    expect(mocks.replace).toHaveBeenCalledWith('/login');
    document.cookie = 'theme=; Max-Age=0; path=/';
  });

  it('still signs out when turning push off never answers', async () => {
    vi.useFakeTimers();
    mocks.disablePush.mockReturnValue(new Promise(() => {}));
    click();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(mocks.signOut).toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith('/login');
  });
});
