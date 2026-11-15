import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BottomNav } from '@/components/layout/BottomNav';
import { Modal } from '@/components/ui/Modal';

vi.mock('next/navigation', () => ({ usePathname: () => '/tasks' }));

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
