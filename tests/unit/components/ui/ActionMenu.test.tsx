import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActionMenu } from '@/components/ui/ActionMenu';

vi.mock('next/link', () => ({
  default: ({ href, children, onClick, ...rest }: { href: string; children: React.ReactNode; onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) => (
    <a href={href} {...rest} onClick={(event) => { event.preventDefault(); onClick?.(event); }}>{children}</a>
  ),
}));

const trigger = () => screen.getByRole('button', { name: 'More actions' });
const openMenu = () => fireEvent.click(trigger());

describe('ActionMenu', () => {
  it('an href item renders as a link with role menuitem, and clicking it closes the menu', () => {
    render(<ActionMenu items={[{ label: 'History', href: '/tasks/history' }]} />);
    openMenu();
    const item = screen.getByRole('menuitem', { name: 'History' });
    expect(item.tagName).toBe('A');
    expect(item).toHaveAttribute('href', '/tasks/history');
    fireEvent.click(item);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('an onSelect item calls its handler and closes the menu', () => {
    const onSelect = vi.fn();
    render(<ActionMenu items={[{ label: 'Import', onSelect }]} />);
    openMenu();
    const item = screen.getByRole('menuitem', { name: 'Import' });
    expect(item.tagName).toBe('BUTTON');
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('a disabled item does nothing and leaves the menu open', () => {
    const onSelect = vi.fn();
    render(<ActionMenu items={[{ label: 'Export', onSelect, disabled: true }]} />);
    openMenu();
    const item = screen.getByRole('menuitem', { name: 'Export' });
    expect(item).toBeDisabled();
    fireEvent.click(item);
    expect(onSelect).not.toHaveBeenCalled();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('ActionMenu keyboard', () => {
  const items = () => [
    { label: 'Edit', onSelect: vi.fn() },
    { label: 'Archive', onSelect: vi.fn(), disabled: true },
    { label: 'Delete', onSelect: vi.fn(), destructive: true },
  ];
  const menuItem = (name: string) => screen.getByRole('menuitem', { name });

  it('opening the menu focuses the first enabled item', async () => {
    render(<ActionMenu items={[{ label: 'Archive', disabled: true }, { label: 'Edit' }, { label: 'Delete' }]} />);
    openMenu();
    await waitFor(() => expect(menuItem('Edit')).toHaveFocus());
  });

  it('opening with ArrowDown from the trigger focuses the first item', async () => {
    render(<ActionMenu items={items()} />);
    trigger().focus();
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    await waitFor(() => expect(menuItem('Edit')).toHaveFocus());
  });

  it('ArrowDown and ArrowUp move between enabled items and wrap; Home and End jump', async () => {
    render(<ActionMenu items={items()} />);
    openMenu();
    await waitFor(() => expect(menuItem('Edit')).toHaveFocus());
    fireEvent.keyDown(menuItem('Edit'), { key: 'ArrowDown' });
    expect(menuItem('Delete')).toHaveFocus();
    fireEvent.keyDown(menuItem('Delete'), { key: 'ArrowDown' });
    expect(menuItem('Edit')).toHaveFocus();
    fireEvent.keyDown(menuItem('Edit'), { key: 'ArrowUp' });
    expect(menuItem('Delete')).toHaveFocus();
    fireEvent.keyDown(menuItem('Delete'), { key: 'Home' });
    expect(menuItem('Edit')).toHaveFocus();
    fireEvent.keyDown(menuItem('Edit'), { key: 'End' });
    expect(menuItem('Delete')).toHaveFocus();
  });

  it('Escape inside the menu closes it and returns focus to the trigger', async () => {
    render(<ActionMenu items={items()} />);
    openMenu();
    await waitFor(() => expect(menuItem('Edit')).toHaveFocus());
    fireEvent.keyDown(menuItem('Edit'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('Escape on the trigger closes an open menu', () => {
    render(<ActionMenu items={items()} />);
    openMenu();
    trigger().focus();
    fireEvent.keyDown(trigger(), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('Tab closes the menu and puts focus back on the trigger so the tab order continues from there', async () => {
    render(<ActionMenu items={items()} />);
    openMenu();
    await waitFor(() => expect(menuItem('Edit')).toHaveFocus());
    fireEvent.keyDown(menuItem('Edit'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('items are reached with the arrow keys, not Tab (roving focus)', () => {
    render(<ActionMenu items={items()} />);
    openMenu();
    for (const item of screen.getAllByRole('menuitem')) expect(item).toHaveAttribute('tabindex', '-1');
  });

  it('items show a focus ring, not only a background change', () => {
    render(<ActionMenu items={[{ label: 'History', href: '/tasks/history' }, { label: 'Edit' }]} />);
    openMenu();
    for (const item of screen.getAllByRole('menuitem')) expect(item.className).toContain('focus-visible:ring-2');
  });

  it('a disabled menu button keeps focus (aria-disabled, so a pending action never drops focus) and does not open', () => {
    const { rerender } = render(<ActionMenu items={items()} />);
    trigger().focus();
    rerender(<ActionMenu items={items()} disabled />);
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(trigger());
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
