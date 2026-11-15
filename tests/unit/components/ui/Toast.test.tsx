import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ToastProvider, useToast } from '@/components/ui/Toast';

function Trigger() {
  const { addToast } = useToast();
  return <button type="button" onClick={() => addToast('Saved.', 'success')}>Go</button>;
}

describe('Toast container', () => {
  it('can be lifted on phones by a page-level --toast-lift (e.g. above a floating action button)', () => {
    render(<ToastProvider><Trigger /></ToastProvider>);
    act(() => { screen.getByRole('button', { name: 'Go' }).click(); });
    const container = screen.getByRole('alert').parentElement!;
    expect(container.className).toContain('bottom-[calc(5rem+env(safe-area-inset-bottom)+var(--toast-lift,0px))]');
    expect(container.className).toContain('lg:bottom-4');
  });
});
