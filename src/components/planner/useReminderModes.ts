'use client';

import { useState } from 'react';

/** Keeps unsaved reminders for each mode while the form stays open. */
export function useReminderModes(initialAllDay: boolean, initialValues: number[]) {
  const [state, setState] = useState({ allDay: initialAllDay, timed: initialAllDay ? [] as number[] : initialValues, daily: initialAllDay ? initialValues : [] as number[], notice: false });
  return {
    allDay: state.allDay,
    reminders: state.allDay ? state.daily : state.timed,
    notice: state.notice,
    setReminders: (values: number[]) => setState((s) => ({ ...s, [s.allDay ? 'daily' : 'timed']: values })),
    setAllDay: (allDay: boolean) => setState((s) => ({ ...s, allDay, notice: s.notice || (s.allDay !== allDay && (s.allDay ? s.daily : s.timed).length > 0) })),
    reset: (allDay: boolean, values: number[]) => setState({ allDay, timed: allDay ? [] : values, daily: allDay ? values : [], notice: false }),
  };
}
