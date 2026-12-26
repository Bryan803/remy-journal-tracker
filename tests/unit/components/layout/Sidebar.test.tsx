import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { destinations } from '@/components/layout/navIcons';
import { Sidebar } from '@/components/layout/Sidebar';

vi.mock('next/navigation', () => ({ usePathname: () => '/tasks' }));
vi.mock('@/components/layout/ThemeToggle', () => ({ ThemeToggle: () => null }));

afterEach(() => window.localStorage.clear());

it('names every destination link while collapsed', () => {
  window.localStorage.setItem('remy-sidebar-collapsed', 'true');
  render(<Sidebar />);
  expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  for (const item of Object.values(destinations)) {
    expect(screen.getByRole('link', { name: item.label })).toHaveAttribute('href', item.href);
  }
});
