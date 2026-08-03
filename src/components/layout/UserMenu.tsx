'use client';

import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import { useState, useRef, useEffect } from 'react';

export function UserMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const [user, setUser] = useState<{
    email?: string;
    avatar_url?: string;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setUser({
          email: data.user.email,
          avatar_url: data.user.user_metadata?.avatar_url,
        });
      }
    });
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
  };

  const initials = user?.email?.charAt(0).toUpperCase() || '?';

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-[var(--primary)] text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
        aria-label="Open account menu"
        aria-expanded={isOpen}
      >
        {user?.avatar_url ? (
          <>
            {/* OAuth avatar URLs are external and not controlled by this app. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={user.avatar_url}
              alt="User avatar"
              className="w-full h-full object-cover"
            />
          </>
        ) : (
          initials
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 z-50 mt-2 w-56 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_45px_rgb(28_41_33_/_0.24)]">
          {user?.email && (
            <div className="truncate border-b border-[var(--border)] px-3 py-2 text-sm text-[var(--muted-foreground)]">
              {user.email}
            </div>
          )}
          <button
            onClick={() => {
              setIsOpen(false);
              router.push('/settings');
            }}
            className="min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm text-[var(--foreground)] hover:bg-[var(--secondary)]"
          >
            Settings
          </button>
          <button
            onClick={handleSignOut}
            className="min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm text-[var(--danger)] hover:bg-[var(--danger-soft)]"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
