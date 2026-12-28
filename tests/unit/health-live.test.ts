import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as healthRoute } from '@/app/api/health/route';
import { openLiveStream } from '@/lib/live';

import { removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDir(dataDir);
});

describe('GET /api/health: live-счётчики и пределы', () => {
  it('показывает активные соединения, хабы и действующие лимиты', async () => {
    const controller = new AbortController();
    const opened = openLiveStream({
      request: new Request('http://localhost/live', {
        signal: controller.signal,
      }),
      hubKey: 'health:test',
      tags: { ip: '203.0.113.1', userId: 'u1', partyId: 'p' },
      createHub: () => ({ onEvent() {} }),
    });
    expect(opened.ok).toBe(true);

    const active = (await (await healthRoute()).json()) as {
      live: {
        connections: number;
        hubs: number;
        limits: Record<string, number>;
      };
    };
    expect(active.live).toEqual({
      connections: 1,
      hubs: 1,
      limits: {
        total: 1000,
        perIp: 64,
        perUser: 8,
        perParty: 24,
        perToken: 4,
      },
    });

    controller.abort();
    const idle = (await (await healthRoute()).json()) as typeof active;
    expect(idle.live.connections).toBe(0);
    expect(idle.live.hubs).toBe(0);
  });

  it('отражает переопределение лимитов и не падает на битом env', async () => {
    vi.stubEnv('DCS_LIVE_MAX_TOTAL', '500');
    vi.stubEnv('DCS_LIVE_MAX_PER_PARTY', '12');
    const overridden = (await (await healthRoute()).json()) as {
      live: { limits: Record<string, number> };
    };
    expect(overridden.live.limits).toMatchObject({
      total: 500,
      perParty: 12,
    });

    vi.stubEnv('DCS_LIVE_MAX_TOTAL', 'много');
    const fallback = (await (await healthRoute()).json()) as {
      live: { limits: Record<string, number> };
    };
    expect(fallback.live.limits.total).toBe(1000);
  });
});
