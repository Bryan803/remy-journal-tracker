import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImageLightbox } from '@/components/journal/ImageLightbox';

const SRC = 'https://storage.example.com/object/sign/journal-images/user/a.webp?token=abc.d-e_f';
const open = () => render(
  <>
    <button type="button">Behind the viewer</button>
    <ImageLightbox images={[{ id: 'a', path: 'user/a.webp', src: SRC, alt: 'A' }]} activeIndex={0} onActiveIndexChange={vi.fn()} onClose={vi.fn()} onRefreshImage={vi.fn()} />
  </>,
);

describe('ImageLightbox controls', () => {
  it('keeps Tab inside the viewer in both directions', () => {
    open();
    const first = screen.getByRole('link', { name: 'Download image' });
    const last = screen.getByRole('button', { name: 'Zoom in' });
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    screen.getByRole('button', { name: 'Behind the viewer' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('asks storage for a download through the same signed link', () => {
    open();
    expect(screen.getByRole('link', { name: 'Download image' })).toHaveAttribute('href', `${SRC}&download=`);
    expect(screen.getByTestId('lightbox-image')).toHaveAttribute('src', SRC);
  });
});
