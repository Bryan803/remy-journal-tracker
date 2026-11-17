import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomNav } from '@/components/layout/BottomNav';
import { Modal } from '@/components/ui/Modal';

let mockPathname = '/tasks';
vi.mock('next/navigation', () => ({ usePathname: () => mockPathname }));

/** z-index of an element from an inline style or a Tailwind `z-N` / `z-[N]` class (jsdom has no stylesheet). */
function zIndexOf(element: Element): number {
  const inline = (element as HTMLElement).style.zIndex;
  if (inline) return Number(inline);
  const match = element.className.toString().match(/(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?:\s|$)/);
  if (!match) throw new Error(`no z-index on ${element.outerHTML.slice(0, 80)}`);
  return Number(match[1] ?? match[2]);
}

describe('BottomNav stacking (phones)', () => {
  it('sits below every Modal layer so modal footers are never covered', () => {
    render(<><BottomNav /><Modal isOpen onClose={() => {}} title="Import tasks"><p>body</p></Modal></>);
    const nav = screen.getByRole('navigation');
    const dialogLayer = screen.getByRole('dialog').parentElement!;
    const backdrop = document.body.querySelector('[aria-hidden="true"].fixed.inset-0')!;
    expect(zIndexOf(nav)).toBeLessThan(zIndexOf(dialogLayer));
    expect(zIndexOf(nav)).toBeLessThan(zIndexOf(backdrop));
  });

  it('keeps the More menu and its backdrop under the nav bar, as before', () => {
    render(<BottomNav />);
    fireEvent.click(screen.getByRole('button', { name: 'More destinations' }));
    const nav = screen.getByRole('navigation');
    expect(zIndexOf(screen.getByRole('menu'))).toBeLessThan(zIndexOf(nav));
    expect(zIndexOf(screen.getByRole('button', { name: 'Close More menu' }))).toBeLessThan(zIndexOf(nav));
  });
});

describe('BottomNav destinations', () => {
  beforeEach(() => { mockPathname = '/tasks'; });

  it('shows Tasks in the bar and moves Journal into More', () => {
    render(<BottomNav />);
    const nav = screen.getByRole('navigation');
    const barLabels = Array.from(nav.querySelectorAll('a')).map((link) => link.textContent);
    expect(barLabels).toEqual(['Home', 'Planner', 'Habits', 'Tasks']);
    fireEvent.click(screen.getByRole('button', { name: 'More destinations' }));
    const moreLabels = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(moreLabels).toEqual(['Journal', 'Notes', 'Private', 'Statistics', 'Settings']);
  });

  it('highlights Tasks on /tasks and More on /journal', () => {
    const { unmount } = render(<BottomNav />);
    expect(screen.getByRole('link', { name: 'Tasks' }).className).toContain('text-[var(--done)]');
    expect(screen.getByRole('button', { name: 'More destinations' }).className).not.toContain('text-[var(--done)]');
    unmount();
    mockPathname = '/journal';
    render(<BottomNav />);
    expect(screen.getByRole('button', { name: 'More destinations' }).className).toContain('text-[var(--done)]');
  });
});

describe('BottomNav keyboard and current page', () => {
  beforeEach(() => { mockPathname = '/tasks'; });

  it('marks the current destination with aria-current, in the bar and in More', () => {
    const { unmount } = render(<BottomNav />);
    expect(screen.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    unmount();
    mockPathname = '/journal';
    render(<BottomNav />);
    fireEvent.click(screen.getByRole('button', { name: 'More destinations' }));
    expect(screen.getByRole('menuitem', { name: 'Journal' })).toHaveAttribute('aria-current', 'page');
  });

  it('moves focus into the menu, between items with the arrows, and back to More on Escape', () => {
    render(<BottomNav />);
    const more = screen.getByRole('button', { name: 'More destinations' });
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'More destinations' });
    expect(screen.getByRole('menuitem', { name: 'Journal' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Notes' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: 'Journal' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(more).toHaveFocus();
  });

  it('keeps the full-screen close backdrop out of the tab order', () => {
    render(<BottomNav />);
    fireEvent.click(screen.getByRole('button', { name: 'More destinations' }));
    expect(screen.getByRole('button', { name: 'Close More menu' })).toHaveAttribute('tabindex', '-1');
  });
});
