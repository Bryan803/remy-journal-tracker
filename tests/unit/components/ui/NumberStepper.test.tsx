import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NumberStepper } from '@/components/ui/NumberStepper';

function Controlled({ initial = 2, step = 1, onCommit }: { initial?: number; step?: number; onCommit?: (n: number) => void }) {
  const [value, setValue] = useState(initial);
  return <NumberStepper value={value} step={step} ariaLabel="pages" onCommit={(next) => { setValue(next); onCommit?.(next); }} />;
}

describe('NumberStepper', () => {
  it('increments and decrements by the step', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={2} step={3} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase pages' }));
    expect(onCommit).toHaveBeenLastCalledWith(5);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease pages' }));
    expect(onCommit).toHaveBeenLastCalledWith(2);
  });

  it('commits a typed value on blur', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={2} onCommit={onCommit} />);
    const input = screen.getByRole('textbox', { name: 'pages' });
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(9);
  });

  it('commits a comma-typed decimal as a dot decimal', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={2} onCommit={onCommit} />);
    const input = screen.getByRole('textbox', { name: 'pages' });
    fireEvent.change(input, { target: { value: '1,5' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(1.5);
  });

  it('reverts to the committed value on invalid input', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={4} onCommit={onCommit} />);
    const input = screen.getByRole('textbox', { name: 'pages' });
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input).toHaveValue('4');
  });

  it('clamps at a floor of 0', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={1} step={5} onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease pages' }));
    expect(onCommit).toHaveBeenLastCalledWith(0);
  });
});
