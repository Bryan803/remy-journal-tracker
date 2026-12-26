import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import type { DayDetailData } from '@/lib/day-detail';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/breaks', () => ({ markBreakDay: vi.fn(), unmarkBreakDay: vi.fn() }));
vi.mock('@/actions/day-tasks', () => ({ createDayTask: vi.fn(), updateDayTask: vi.fn(), updateDayTaskProgress: vi.fn(), updateDayTaskNote: vi.fn(), completeDayTaskAtTime: vi.fn(), setDayTaskCompleted: vi.fn(), deleteDayTask: vi.fn() }));
vi.mock('@/lib/habits/completions', () => ({ recordCompletion: vi.fn() }));

const habit = (id: string, name: string, schedule_type: string, schedule_config: object) => ({ id, user_id: 'u', category_id: null, name, description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type, schedule_config, is_active: true, carry_over: false, created_at: '2026-11-01T00:00:00Z', updated_at: '' });
const done = (habit_id: string) => ({ id: `${habit_id}-mon`, habit_id, completed_date: '2026-11-23', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });

describe('DayDetailWorkspace with a week of completions', () => {
  it('shows the weekly count and keeps other days out of the selected day', () => {
    const detail = {
      userId: 'u', dateKey: '2026-11-26', todayKey: '2026-11-30', timeZone: 'UTC', assignedTasks: [], carryoverTasks: [], reminders: [], overdueReminders: [], journalEntry: null, journalLocked: false, breakDays: [], breakRecord: null,
      habits: [habit('swim', 'Swim', 'times_per_week', { times: 3 }), habit('run', 'Run', 'daily', {})],
      completions: [done('swim'), done('run')],
    } as unknown as DayDetailData;
    render(<DayDetailWorkspace userId="u" detail={detail} />);
    expect(screen.getByText('Swim')).toBeInTheDocument();
    expect(screen.getByText('1 / 3 this week')).toBeInTheDocument();
    expect(screen.getByText('0 / 1')).toBeInTheDocument();
    expect(screen.getByText('0 of 1 today · 1 of 3 this week')).toBeInTheDocument();
  });
});
