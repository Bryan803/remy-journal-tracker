import { describe, expect, it, vi } from 'vitest';
import { viewport } from '@/app/layout';

vi.mock('next/font/google', () => ({
  Plus_Jakarta_Sans: () => ({ variable: '' }),
  Fraunces: () => ({ variable: '' }),
}));

describe('root viewport', () => {
  it('covers the safe area and keeps zoom allowed', () => {
    expect(viewport.viewportFit).toBe('cover');
    expect(viewport.width).toBe('device-width');
    expect(viewport.initialScale).toBe(1);
    expect(viewport).not.toHaveProperty('maximumScale');
    expect(viewport).not.toHaveProperty('userScalable');
  });
});
