import { beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { getPlannerPreferences, updatePlannerAutoResolve, updatePlannerWorkingHours } from '@/actions/preferences';
import { loadPlannerPreferencesForUser } from '@/lib/auth/current';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_PLANNER_PREFERENCES, validateWorkingHours } from '@/lib/planner/working-hours';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

type AuthResult = { data: { user: { id: string } | null }; error: unknown };
const signedIn: AuthResult = { data: { user: { id: 'user-1' } }, error: null };
const signedOut: AuthResult = { data: { user: null }, error: null };

function readClient(row: unknown, error: unknown = null, user: AuthResult = signedIn) {
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: row, error }) };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  const from = vi.fn(() => query);
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => user }, from } as never);
  return { from, query };
}

function writeClient(user: AuthResult = signedIn, error: unknown = null) {
  const eq = vi.fn().mockResolvedValue({ error });
  const update = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ update }));
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => user }, from } as never);
  return { from, update, eq };
}

describe('planner preferences', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('getPlannerPreferences', () => {
    it('returns the stored working hours as HH:MM and the auto-resolve flag', async () => {
      const { from, query } = readClient({ planner_work_start: '06:30:00', planner_work_end: '21:45:00', planner_auto_resolve: true });
      expect(await getPlannerPreferences()).toEqual({ data: { workStart: '06:30', workEnd: '21:45', autoResolve: true }, error: null });
      expect(from).toHaveBeenCalledWith('profiles');
      expect(query.select).toHaveBeenCalledWith('planner_work_start, planner_work_end, planner_auto_resolve');
      expect(query.eq).toHaveBeenCalledWith('id', 'user-1');
    });

    it('falls back to 07:00-22:00 without auto-resolve when the profile row is missing', async () => {
      readClient(null);
      expect(await getPlannerPreferences()).toEqual({ data: { workStart: '07:00', workEnd: '22:00', autoResolve: false }, error: null });
    });

    it('falls back to defaults when the columns cannot be read', async () => {
      const failure = { message: 'column profiles.planner_work_start does not exist' };
      readClient(null, failure);
      const result = await getPlannerPreferences();
      expect(result.data).toEqual(DEFAULT_PLANNER_PREFERENCES);
      expect(result.error).toBe(failure);
    });

    it('returns defaults without querying for a signed-out visitor', async () => {
      const { from } = readClient(null, null, signedOut);
      const result = await getPlannerPreferences();
      expect(result.data).toEqual(DEFAULT_PLANNER_PREFERENCES);
      expect(result.error?.message).toBe('Unauthorized');
      expect(from).not.toHaveBeenCalled();
    });

    it('exposes a loader scoped to a server-verified user for server pages', async () => {
      const { query } = readClient({ planner_work_start: '08:00:00', planner_work_end: '17:00:00', planner_auto_resolve: false });
      const supabase = await createClient();
      const result = await loadPlannerPreferencesForUser(supabase, 'verified-user');
      expect(result.data).toEqual({ workStart: '08:00', workEnd: '17:00', autoResolve: false });
      expect(query.eq).toHaveBeenCalledWith('id', 'verified-user');
    });
  });

  describe('validateWorkingHours', () => {
    it('accepts a valid window', () => {
      expect(validateWorkingHours('07:00', '22:00')).toBeNull();
      expect(validateWorkingHours('00:00', '23:55')).toBeNull();
    });

    it.each([
      ['7:00', '22:00'], ['07:00', '22:00:00'], ['24:00', '23:00'], ['07:60', '22:00'], ['', '22:00'], [null, '22:00'], ['07:00', 2200],
    ])('rejects a malformed time (%s, %s)', (start, end) => {
      expect(validateWorkingHours(start, end)).toBe('Enter a valid time.');
    });
  });

  describe('updatePlannerWorkingHours', () => {
    it('saves a valid window to the signed-in profile and refreshes Planner views', async () => {
      const { from, update, eq } = writeClient();
      expect(await updatePlannerWorkingHours('06:05', '20:30')).toEqual({ error: null });
      expect(from).toHaveBeenCalledWith('profiles');
      expect(update).toHaveBeenCalledWith({ planner_work_start: '06:05', planner_work_end: '20:30' });
      expect(eq).toHaveBeenCalledWith('id', 'user-1');
      expect(revalidatePath).toHaveBeenCalledWith('/planner');
      expect(revalidatePath).toHaveBeenCalledWith('/settings/planner');
    });

    it.each([['09:00', '09:00'], ['18:00', '09:00']])('rejects end not after start (%s-%s)', async (start, end) => {
      const result = await updatePlannerWorkingHours(start, end);
      expect(result.error?.message).toBe('End must be after start.');
      expect(createClient).not.toHaveBeenCalled();
    });

    it.each([['07:03', '22:00'], ['07:00', '21:58']])('rejects times off the 5-minute grid (%s-%s)', async (start, end) => {
      const result = await updatePlannerWorkingHours(start, end);
      expect(result.error?.message).toBe('Times must use 5-minute steps.');
      expect(createClient).not.toHaveBeenCalled();
    });

    it.each([['7am', '22:00'], ['07:00', '25:00'], ['07:00:00', '22:00']])('rejects a bad format (%s-%s)', async (start, end) => {
      const result = await updatePlannerWorkingHours(start, end);
      expect(result.error?.message).toBe('Enter a valid time.');
      expect(createClient).not.toHaveBeenCalled();
    });

    it('rejects a signed-out caller without writing', async () => {
      const { from } = writeClient(signedOut);
      const result = await updatePlannerWorkingHours('07:00', '22:00');
      expect(result.error?.message).toBe('Unable to update working hours.');
      expect(from).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('reports a database failure without revalidating', async () => {
      writeClient(signedIn, { message: 'check violation' });
      const result = await updatePlannerWorkingHours('07:00', '22:00');
      expect(result.error?.message).toBe('Unable to update working hours.');
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  });

  describe('updatePlannerAutoResolve', () => {
    it('saves the flag to the signed-in profile', async () => {
      const { update, eq } = writeClient();
      expect(await updatePlannerAutoResolve(true)).toEqual({ error: null });
      expect(update).toHaveBeenCalledWith({ planner_auto_resolve: true });
      expect(eq).toHaveBeenCalledWith('id', 'user-1');
      expect(revalidatePath).toHaveBeenCalledWith('/planner');
    });

    it('rejects a non-boolean value before opening a database client', async () => {
      const result = await updatePlannerAutoResolve('yes' as unknown as boolean);
      expect(result.error?.message).toBe('Unable to update Planner settings.');
      expect(createClient).not.toHaveBeenCalled();
    });

    it('rejects a signed-out caller without writing', async () => {
      const { from } = writeClient(signedOut);
      expect((await updatePlannerAutoResolve(false)).error?.message).toBe('Unable to update Planner settings.');
      expect(from).not.toHaveBeenCalled();
    });
  });
});
