import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

const themeState = vi.hoisted(() => ({ theme: 'light', setTheme: vi.fn() }));

vi.mock('next-themes', () => ({
  useTheme: () => themeState,
}));

describe('ThemeToggle', () => {
  beforeEach(() => {
    themeState.theme = 'light';
    themeState.setTheme = vi.fn();
  });

  it('exposes light, dark, and peach blossom as an accessible radiogroup', () => {
    render(<ThemeToggle />);
    const group = screen.getByRole('radiogroup', { name: /theme/i });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Light' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Peach blossom' })).toBeInTheDocument();
  });

  it('marks the active theme as checked', () => {
    themeState.theme = 'peach-blossom';
    render(<ThemeToggle />);
    expect(screen.getByRole('radio', { name: 'Peach blossom' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'false');
  });

  it('selecting peach blossom applies the peach-blossom theme', () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('radio', { name: 'Peach blossom' }));
    expect(themeState.setTheme).toHaveBeenCalledWith('peach-blossom');
  });

  it('leaves no radio checked while following the system theme', () => {
    themeState.theme = 'system';
    render(<ThemeToggle />);
    for (const name of ['Light', 'Dark', 'Peach blossom']) {
      expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false');
    }
  });
});
