import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { timeServerStage, timingFetch, withServerTiming } from '@/lib/server-timing';

let logs: ReturnType<typeof vi.spyOn>;
beforeEach(() => { logs = vi.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const records = () => logs.mock.calls.map(call => JSON.parse(String(call[1])) as { scope: string; outcome: string; stages: { stage: string; durationMs: number }[] });

it('is silent without the exact opt-in and preserves return values', async () => {
  vi.stubEnv('REMY_SERVER_TIMING', '0');
  expect(await withServerTiming('page:test', () => timeServerStage('auth', () => 42))).toBe(42);
  expect(logs).not.toHaveBeenCalled();
});

it('reports returned and thrown callbacks without swallowing errors', async () => {
  vi.stubEnv('REMY_SERVER_TIMING', '1');
  await withServerTiming('page:ok', () => timeServerStage('auth', () => 42));
  const error = new Error('private failure details');
  await expect(withServerTiming('page:error', () => { throw error; })).rejects.toBe(error);
  expect(records().map(row => row.outcome)).toEqual(['returned', 'threw']);
  expect(records()[0].stages[0]).toMatchObject({ stage: 'auth', durationMs: expect.any(Number) });
  expect(JSON.stringify(logs.mock.calls)).not.toContain(error.message);
});

it('isolates nested and concurrent stage scopes', async () => {
  vi.stubEnv('REMY_SERVER_TIMING', '1');
  await Promise.all([
    withServerTiming('outer', async () => { await withServerTiming('inner', () => timeServerStage('inner-stage', () => 1)); await timeServerStage('outer-stage', () => 2); }),
    withServerTiming('parallel', () => timeServerStage('parallel-stage', () => 3)),
  ]);
  for (const scope of ['outer', 'inner', 'parallel']) expect(records().find(row => row.scope === scope)?.stages.map(stage => stage.stage)).toEqual([`${scope}-stage`]);
});

it('records only fixed endpoint labels and never request filters, headers or bodies', async () => {
  vi.stubEnv('REMY_SERVER_TIMING', '1');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
  await withServerTiming('page:test', () => timingFetch('https://example.test/rest/v1/habits?user_id=secret-user', { headers: { Authorization: 'secret-token' }, body: 'secret-body', method: 'POST' }));
  expect(records()[0].stages[0].stage).toBe('db:POST:habits');
  expect(JSON.stringify(logs.mock.calls)).not.toMatch(/secret-|example.test|user_id/);
});
