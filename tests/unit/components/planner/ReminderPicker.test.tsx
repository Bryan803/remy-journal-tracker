import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { ReminderPicker } from '@/components/planner/ReminderPicker';
import { useReminderModes } from '@/components/planner/useReminderModes';
function Harness() {
  const modes = useReminderModes(false, [10, 17]);
  return <><button onClick={() => modes.setAllDay(!modes.allDay)}>Switch mode</button><ReminderPicker values={modes.reminders} onChange={modes.setReminders} isAllDay={modes.allDay} />{modes.notice && <p>Mode changed</p>}</>;
}
it('restores reminders per mode, removes saved values and announces duplicate errors', () => {
  render(<Harness />);
  expect(screen.getByRole('checkbox', { name: '10 min' })).toBeChecked();
  fireEvent.click(screen.getByText('Custom'));
  fireEvent.change(screen.getByLabelText('Number'), { target: { value: '17' } });
  fireEvent.click(screen.getByText('Add'));
  expect(screen.getByRole('alert')).toHaveTextContent('already selected');
  fireEvent.click(screen.getByRole('button', { name: 'Remove 17 min before' }));
  fireEvent.click(screen.getByText('Switch mode'));
  expect(screen.getByText('Mode changed')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add on the day reminder' }));
  expect(screen.getByRole('button', { name: 'Remove On the day, 09:00' })).toBeInTheDocument();
  fireEvent.click(screen.getByText('Switch mode'));
  expect(screen.getByRole('checkbox', { name: '10 min' })).toBeChecked();
  fireEvent.click(screen.getByText('Switch mode'));
  expect(screen.getByRole('button', { name: 'Remove On the day, 09:00' })).toBeInTheDocument();
});
