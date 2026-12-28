import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseRuntimeEnv } from '@/lib/env';
import { getLiveLimits, LIVE_LIMIT_DEFAULTS, openLiveStream } from '@/lib/live';

import {
  activeLiveConnections,
  activeLiveHubs,
  busListenerCount,
} from '@tests/support/display-sse';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('live: лимиты из окружения', () => {
  it('по умолчанию даёт пределы эталонного профиля', () => {
    expect(getLiveLimits({})).toEqual({
      total: 1000,
      perIp: 64,
      perUser: 8,
      perParty: 24,
      perToken: 4,
    });
    expect(LIVE_LIMIT_DEFAULTS).toMatchObject({
      total: 1000,
      perIp: 64,
      perUser: 8,
      perParty: 24,
      perToken: 4,
    });
  });

  it('принимает все пять переменных и переопределяет каждый предел', () => {
    const source = {
      DCS_LIVE_MAX_TOTAL: '500',
      DCS_LIVE_MAX_PER_IP: '32',
      DCS_LIVE_MAX_PER_USER: '4',
      DCS_LIVE_MAX_PER_PARTY: '12',
      DCS_LIVE_MAX_PER_TOKEN: '2',
    };
    expect(getLiveLimits(source)).toEqual({
      total: 500,
      perIp: 32,
      perUser: 4,
      perParty: 12,
      perToken: 2,
    });
    expect(parseRuntimeEnv(source)).toMatchObject({
      DCS_LIVE_MAX_TOTAL: 500,
      DCS_LIVE_MAX_PER_IP: 32,
      DCS_LIVE_MAX_PER_USER: 4,
      DCS_LIVE_MAX_PER_PARTY: 12,
      DCS_LIVE_MAX_PER_TOKEN: 2,
    });
  });

  it('удерживает 300 потоков эталонного профиля под дефолтными лимитами', async () => {
    const connections = activeLiveConnections();
    const hubs = activeLiveHubs();
    const listeners = busListenerCount();
    const controllers: AbortController[] = [];
    const open = (
      hubKey: string,
      tags: Parameters<typeof openLiveStream>[0]['tags'],
    ) => {
      const controller = new AbortController();
      controllers.push(controller);
      const opened = openLiveStream({
        request: new Request('http://localhost/live', {
          signal: controller.signal,
        }),
        hubKey,
        tags,
        createHub: () => ({ onEvent() {} }),
      });
      expect(opened.ok).toBe(true);
    };

    try {
      for (let table = 0; table < 100; table += 1) {
        for (let player = 0; player < 2; player += 1) {
          const index = table * 2 + player;
          open(`table:${table}`, {
            ip: `198.51.100.${index + 1}`,
            userId: `u-${table}-${player}`,
            partyId: `p-${table}`,
          });
        }
      }
      for (let tv = 0; tv < 100; tv += 1) {
        open(`tv:${tv}`, {
          ip: `203.0.113.${tv + 1}`,
          token: `tv-${tv}`,
        });
      }
      expect(activeLiveConnections()).toBe(connections + 300);
      expect(activeLiveHubs()).toBe(hubs + 200);
      expect(busListenerCount()).toBe(listeners + 200);
    } finally {
      for (const controller of controllers) controller.abort();
    }
    await Promise.resolve();
    expect(activeLiveConnections()).toBe(connections);
    expect(activeLiveHubs()).toBe(hubs);
    expect(busListenerCount()).toBe(listeners);
  });

  it('невалидное значение падает при разборе, а не превращается в дефолт', () => {
    expect(() => getLiveLimits({ DCS_LIVE_MAX_PER_USER: '0' })).toThrow();
    expect(() =>
      parseRuntimeEnv({ DCS_LIVE_MAX_PER_PARTY: 'много' }),
    ).toThrow();
  });
});
