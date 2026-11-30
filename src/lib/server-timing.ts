import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

interface TimingStage {
  stage: string;
  startMs: number;
  durationMs: number;
}

interface TimingScope {
  scope: string;
  id: string;
  started: number;
  stages: TimingStage[];
}

const timings = new AsyncLocalStorage<TimingScope>();
const enabled = () => process.env.REMY_SERVER_TIMING === '1';
const milliseconds = (value: number) => Math.round(value * 100) / 100;

export async function withServerTiming<T>(scope: string, operation: () => T | PromiseLike<T>): Promise<T> {
  if (!enabled()) return operation();
  const context: TimingScope = { scope, id: randomUUID(), started: performance.now(), stages: [] };
  return timings.run(context, async () => {
    let outcome = 'returned';
    try {
      return await operation();
    } catch (error) {
      outcome = 'threw';
      throw error;
    } finally {
      console.info('[server-timing]', JSON.stringify({
        scope, id: context.id, totalMs: milliseconds(performance.now() - context.started),
        outcome, stages: context.stages,
      }));
    }
  });
}

export async function timeServerStage<T>(stage: string, operation: () => T | PromiseLike<T>): Promise<T> {
  if (!enabled()) return operation();
  const context = timings.getStore();
  if (!context) return withServerTiming(stage, operation);
  const started = performance.now();
  try {
    return await operation();
  } finally {
    context.stages.push({
      stage, startMs: milliseconds(started - context.started),
      durationMs: milliseconds(performance.now() - started),
    });
  }
}

export const timingFetch: typeof fetch = async (input, init) => {
  if (!enabled()) return fetch(input, init);
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  // Only fixed endpoint names are logged; URL filters, headers and bodies can contain private data.
  const database = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
  const auth = url.pathname.match(/^\/auth\/v1\/(user|token|\.well-known\/jwks\.json)$/);
  const stage = database ? `db:${method}:${database[1]}` : auth ? `auth:${method}:${auth[1]}` : 'supabase:request';
  return timeServerStage(stage, () => fetch(input, init));
};

export function withServerTimingPage<Args extends unknown[], Result>(scope: string, page: (...args: Args) => Promise<Result>) {
  return (...args: Args) => withServerTiming(scope, () => page(...args));
}
