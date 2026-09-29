import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import LiveMarkdownEditor from '@/components/journal/editor/LiveMarkdownEditor';
it('renders live preview, toggles a task and emits unchanged Markdown content', async () => {
  const change = vi.fn();
  render(<LiveMarkdownEditor value={'Intro\n\n- [ ] Read\n\n| A | B |\n| --- | --- |\n| C | D |'} onChange={change} />);
  expect(screen.getByRole('textbox', { name: 'Journal writing' })).toBeInTheDocument();
  expect(screen.getByRole('table')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Complete Read' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith(expect.stringContaining('- [x] Read')));
});
it('updates external content without triggering autosave and handles toolbar edits', async () => {
  const change = vi.fn();
  const { rerender } = render(<LiveMarkdownEditor value="Old" onChange={change} />);
  rerender(<LiveMarkdownEditor value="New content" onChange={change} />);
  expect(screen.getByRole('textbox')).toHaveTextContent('New content');
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
  await waitFor(() => expect(change).toHaveBeenCalled());
});
