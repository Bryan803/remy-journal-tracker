import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { enablePush } from '@/lib/push/client';
import { savePushSubscription } from '@/actions/push';

vi.mock('@/actions/push', () => ({
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
}));

describe('enablePush', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'AAAA');
    const json = { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } };
    const registration = { pushManager: { subscribe: vi.fn().mockResolvedValue({ toJSON: () => json }) } };
    vi.stubGlobal('Notification', { requestPermission: vi.fn().mockResolvedValue('granted') });
    vi.stubGlobal('PushManager', class {});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: vi.fn().mockResolvedValue(registration), ready: Promise.resolve(registration) },
    });
    vi.mocked(savePushSubscription).mockResolvedValue({ error: null } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('enablePush passes the browser zone to savePushSubscription', async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(await enablePush()).toBeNull();
    expect(savePushSubscription).toHaveBeenCalledWith(
      { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } },
      zone,
    );
  });
});
