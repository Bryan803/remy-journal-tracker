import { act, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

const ROW_HEIGHT = 48;

/**
 * jsdom lays nothing out, so every rect is 0×0 and the keyboard sensor finds nowhere to move to.
 * Gives each list row a rect from its position in the list, as a ruled list of equal rows would have.
 */
export function mockRowLayout() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.closest('li');
    const index = row?.parentElement ? Array.from(row.parentElement.children).indexOf(row) : 0;
    const top = index * ROW_HEIGHT;
    return { x: 0, y: top, top, left: 0, width: 320, height: ROW_HEIGHT, right: 320, bottom: top + ROW_HEIGHT, toJSON: () => ({}) } as DOMRect;
  });
}

/** One key press on a drag handle (or on the document mid-drag), then let dnd-kit's timers and effects settle. */
export async function press(target: Element, code: 'Space' | 'ArrowDown' | 'ArrowUp' | 'Escape') {
  await act(async () => {
    fireEvent.keyDown(target, { code, key: code === 'Space' ? ' ' : code });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}
