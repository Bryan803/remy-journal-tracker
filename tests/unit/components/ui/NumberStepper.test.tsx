import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NumberStepper } from '@/components/ui/NumberStepper';

function Controlled({ initial = 2, step = 1, clearOnEnter = false, onCommit }: { initial?: number; step?: number; clearOnEnter?: boolean; onCommit?: (n: number) => void }) {
  const [value, setValue] = useState(initial);
  return <NumberStepper value={value} step={step} ariaLabel="pages" clearOnEnter={clearOnEnter} onCommit={(next) => { setValue(next); onCommit?.(next); }} />;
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

  it('keeps what the user is typing when the value changes from outside', () => {
    const { rerender } = render(<NumberStepper value={2} ariaLabel="pages" onCommit={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: 'pages' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '7' } });
    rerender(<NumberStepper value={3} ariaLabel="pages" onCommit={vi.fn()} />);
    expect(input).toHaveValue('7');
    fireEvent.blur(input);
    expect(input).toHaveValue('7');
    rerender(<NumberStepper value={7} ariaLabel="pages" onCommit={vi.fn()} />);
    rerender(<NumberStepper value={4} ariaLabel="pages" onCommit={vi.fn()} />);
    expect(input).toHaveValue('4');
  });

  it('does not snap back to an older value while a newer local value is pending', () => {
    const onCommit = vi.fn();
    const { rerender } = render(<NumberStepper value={2} ariaLabel="pages" onCommit={onCommit} />);
    const input = screen.getByRole('textbox', { name: 'pages' });
    fireEvent.click(screen.getByRole('button', { name: 'Increase pages' }));
    expect(onCommit).toHaveBeenLastCalledWith(3);
    rerender(<NumberStepper value={1} ariaLabel="pages" onCommit={onCommit} />);
    expect(input).toHaveValue('3');
    rerender(<NumberStepper value={3} ariaLabel="pages" onCommit={onCommit} />);
    expect(input).toHaveValue('3');
    rerender(<NumberStepper value={5} ariaLabel="pages" onCommit={onCommit} />);
    expect(input).toHaveValue('5');
  });

  it('settles rapid + + + - on the final value', () => {
    const onCommit = vi.fn();
    render(<Controlled initial={2} onCommit={onCommit} />);
    const plus = screen.getByRole('button', { name: 'Increase pages' });
    fireEvent.click(plus); fireEvent.click(plus); fireEvent.click(plus);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease pages' }));
    expect(onCommit.mock.calls.map(([next]) => next)).toEqual([3, 4, 5, 4]);
    expect(screen.getByRole('textbox', { name: 'pages' })).toHaveValue('4');
  });

  describe('delta mode (clearOnEnter)', () => {
    it('starts empty and applies a signed delta on Enter, then clears', () => {
      const onCommit = vi.fn();
      render(<Controlled initial={3} clearOnEnter onCommit={onCommit} />);
      const input = screen.getByRole('textbox', { name: 'Add to or subtract from pages; press Enter' });
      expect(input).toHaveValue('');
      fireEvent.change(input, { target: { value: '2' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onCommit).toHaveBeenLastCalledWith(5); // 3 + 2
      expect(input).toHaveValue('');
    });

    it('subtracts a negative delta and clamps at 0', () => {
      const onCommit = vi.fn();
      render(<Controlled initial={1} clearOnEnter onCommit={onCommit} />);
      const input = screen.getByRole('textbox', { name: 'Add to or subtract from pages; press Enter' });
      fireEvent.change(input, { target: { value: '-5' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onCommit).toHaveBeenLastCalledWith(0); // clamp(1 - 5)
      expect(input).toHaveValue('');
    });

    it('stays empty after the value prop updates (optimistic sync does not repopulate)', () => {
      const onCommit = vi.fn();
      render(<Controlled initial={3} clearOnEnter onCommit={onCommit} />);
      const input = screen.getByRole('textbox', { name: 'Add to or subtract from pages; press Enter' });
      fireEvent.change(input, { target: { value: '4' } });
      fireEvent.keyDown(input, { key: 'Enter' }); // value becomes 7 via Controlled
      expect(input).toHaveValue('');
    });

    it('is a no-op on empty / lone sign', () => {
      const onCommit = vi.fn();
      render(<Controlled initial={3} clearOnEnter onCommit={onCommit} />);
      const input = screen.getByRole('textbox', { name: 'Add to or subtract from pages; press Enter' });
      fireEvent.change(input, { target: { value: '-' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onCommit).not.toHaveBeenCalled();
      expect(input).toHaveValue('');
    });

    it('buttons still step the absolute value and leave the field empty', () => {
      const onCommit = vi.fn();
      render(<Controlled initial={2} step={3} clearOnEnter onCommit={onCommit} />);
      fireEvent.click(screen.getByRole('button', { name: 'Increase pages' }));
      expect(onCommit).toHaveBeenLastCalledWith(5);
      expect(screen.getByRole('textbox', { name: 'Add to or subtract from pages; press Enter' })).toHaveValue('');
    });
  });

  describe('label motion', () => {
    function Labelled({ initial = 2 }: { initial?: number }) {
      const [value, setValue] = useState(initial);
      return <NumberStepper value={value} label={`${value} / 5 pages`} ariaLabel="pages" onCommit={setValue} />;
    }

    it('does not animate the label on first render', () => {
      const { container } = render(<Labelled />);
      expect(screen.getByText('2 / 5 pages')).not.toHaveAttribute('data-roll');
      expect(container.querySelector('.number-roll__prev')).toBeNull();
    });

    it('rolls the new value in with the real text and keeps the outgoing copy out of the text and accessibility trees', () => {
      const { container } = render(<Labelled />);
      fireEvent.click(screen.getByRole('button', { name: 'Increase pages' }));
      expect(screen.getByText('3 / 5 pages')).toHaveAttribute('data-roll', 'up');
      expect(screen.queryByText('2 / 5 pages')).toBeNull();
      const prev = container.querySelector('.number-roll__prev')!;
      expect(prev).toHaveAttribute('aria-hidden', 'true');
      expect(prev).toHaveAttribute('data-text', '2 / 5 pages');
      expect(prev).toHaveAttribute('data-roll', 'up');
      expect(prev.textContent).toBe('');
    });

    it('rolls down when the value decreases', () => {
      render(<Labelled />);
      fireEvent.click(screen.getByRole('button', { name: 'Decrease pages' }));
      expect(screen.getByText('1 / 5 pages')).toHaveAttribute('data-roll', 'down');
    });
  });

  it('gives both step buttons press feedback', () => {
    render(<Controlled />);
    expect(screen.getByRole('button', { name: 'Increase pages' })).toHaveClass('stepper-btn');
    expect(screen.getByRole('button', { name: 'Decrease pages' })).toHaveClass('stepper-btn');
  });
});
