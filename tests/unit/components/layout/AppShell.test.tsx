import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/layout/AppShell';

let pathname = '/tasks';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/components/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('@/components/layout/BottomNav', () => ({ BottomNav: () => null }));
vi.mock('@/components/layout/NavigationFeedback', () => ({ NavigationFeedback: () => null }));

const classes = () => screen.getByRole('main').className.split(/\s+/);

describe('AppShell main padding (phones)', () => {
  for (const path of ['/tasks', '/planner']) {
    it(`clears the BottomNav and the home indicator on ${path}`, () => {
      pathname = path;
      render(<AppShell><p>page</p></AppShell>);
      const list = classes();
      expect(list).toContain('pb-[calc(5rem+env(safe-area-inset-bottom))]');
      expect(list).toContain('lg:pb-6');
      // A responsive all-sides padding (e.g. md:p-6) is emitted after pb-* and would undo the clearance
      // between md and lg, where the BottomNav is still shown.
      expect(list.filter((c) => /^(?:[a-z]+:)?p-/.test(c))).toEqual([]);
    });
  }
});
