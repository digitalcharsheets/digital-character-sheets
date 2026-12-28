import { afterEach, describe, expect, it, vi } from 'vitest';

import { publishChange } from '@/lib/events';
import { openLiveStream, type LiveHubHandlers } from '@/lib/live';

import {
  activeLiveConnections,
  activeLiveHubs,
  busListenerCount,
  expectDisplayReady,
  nextEventWithin,
  SseProbe,
} from '@tests/support/display-sse';

/**
 * ─── LANDMARK: LIVE CORE CONTRACT ───────────────────────────────────────────
 * Транспорт проверяется без доменного адаптера: хаб, общий слушатель шины,
 * heartbeat, лимит тока, адресная отправка по meta и очистка при обрыве.
 * ТВ-специфика остаётся в display-sse-тестах.
 */
interface OpenedStream {
  controller: AbortController;
  probe: SseProbe;
  close: () => Promise<void>;
}

const opened: OpenedStream[] = [];

afterEach(async () => {
  for (const stream of opened.splice(0)) await stream.close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function openStream({
  hubKey,
  token,
  ip,
  meta,
  createHub,
}: {
  hubKey: string;
  token: string;
  ip: string;
  meta?: unknown;
  createHub: () => LiveHubHandlers;
}): OpenedStream | null {
  const controller = new AbortController();
  const result = openLiveStream({
    request: new Request('http://localhost/live', {
      signal: controller.signal,
    }),
    hubKey,
    tags: { token, ip },
    meta,
    createHub,
  });
  if (!result.ok) return null;
  if (!result.response.body) throw new Error('live: нет тела SSE-потока.');
  const probe = new SseProbe(result.response.body);
  const stream = {
    controller,
    probe,
    close: async () => {
      await probe.cancel();
      controller.abort();
    },
  };
  opened.push(stream);
  return stream;
}

const broadcastOnParty: LiveHubHandlers = {
  onEvent(event, hub) {
    if (event.type === 'party') hub.broadcastChanged();
  },
};

describe('live: хаб и транспорт', () => {
  it('делит один слушатель и heartbeat на хаб, рассылает changed и всё снимает', async () => {
    vi.useFakeTimers();
    const baselineListeners = busListenerCount();
    const baselineTimers = vi.getTimerCount();
    const baselineConnections = activeLiveConnections();
    const baselineHubs = activeLiveHubs();

    const first = openStream({
      hubKey: 'test:fanout',
      token: 'token-fanout',
      ip: '203.0.113.1',
      createHub: () => broadcastOnParty,
    });
    const second = openStream({
      hubKey: 'test:fanout',
      token: 'token-fanout',
      ip: '203.0.113.2',
      createHub: () => broadcastOnParty,
    });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    await expectDisplayReady(first!.probe);
    await expectDisplayReady(second!.probe);

    expect(activeLiveConnections()).toBe(baselineConnections + 2);
    expect(activeLiveHubs()).toBe(baselineHubs + 1);
    expect(busListenerCount()).toBe(baselineListeners + 1);
    expect(vi.getTimerCount()).toBe(baselineTimers + 1);

    publishChange({ type: 'party', partyId: 'p' });
    expect(await first!.probe.nextEvent()).toEqual({
      event: 'changed',
      data: '{}',
    });
    expect(await second!.probe.nextEvent()).toEqual({
      event: 'changed',
      data: '{}',
    });

    await first!.close();
    await second!.close();
    expect(activeLiveConnections()).toBe(baselineConnections);
    expect(activeLiveHubs()).toBe(baselineHubs);
    expect(busListenerCount()).toBe(baselineListeners);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('обрыв одного соединения не рвёт соседнее в том же хабе', async () => {
    const baselineConnections = activeLiveConnections();
    const baselineListeners = busListenerCount();
    const first = openStream({
      hubKey: 'test:abort',
      token: 'token-abort',
      ip: '203.0.113.11',
      createHub: () => broadcastOnParty,
    });
    const second = openStream({
      hubKey: 'test:abort',
      token: 'token-abort',
      ip: '203.0.113.12',
      createHub: () => broadcastOnParty,
    });
    await expectDisplayReady(first!.probe);
    await expectDisplayReady(second!.probe);

    first!.controller.abort();
    await Promise.resolve();
    expect(activeLiveConnections()).toBe(baselineConnections + 1);
    expect(busListenerCount()).toBe(baselineListeners + 1);

    publishChange({ type: 'party', partyId: 'p' });
    expect(await second!.probe.nextEvent()).toEqual({
      event: 'changed',
      data: '{}',
    });

    await second!.close();
    expect(activeLiveConnections()).toBe(baselineConnections);
    expect(busListenerCount()).toBe(baselineListeners);
  });

  it('не открывает сверх лимита токена и не занимает хаб при отказе', async () => {
    vi.useFakeTimers();
    const baselineHubs = activeLiveHubs();
    const baselineListeners = busListenerCount();
    const baselineTimers = vi.getTimerCount();
    const baselineConnections = activeLiveConnections();

    for (let index = 0; index < 4; index += 1) {
      const stream = openStream({
        hubKey: 'test:limit',
        token: 'token-limit',
        ip: `203.0.113.${20 + index}`,
        createHub: () => broadcastOnParty,
      });
      expect(stream).not.toBeNull();
      await expectDisplayReady(stream!.probe);
    }
    const refused = openStream({
      hubKey: 'test:limit',
      token: 'token-limit',
      ip: '203.0.113.30',
      createHub: () => broadcastOnParty,
    });
    expect(refused).toBeNull();
    expect(activeLiveConnections()).toBe(baselineConnections + 4);
    expect(activeLiveHubs()).toBe(baselineHubs + 1);
    expect(busListenerCount()).toBe(baselineListeners + 1);
    expect(vi.getTimerCount()).toBe(baselineTimers + 1);

    for (const stream of opened) await stream.close();
    opened.length = 0;
    expect(activeLiveConnections()).toBe(baselineConnections);
    expect(activeLiveHubs()).toBe(baselineHubs);
    expect(busListenerCount()).toBe(baselineListeners);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('держит лимит IP поверх разных токенов и освобождает слот после закрытия', async () => {
    vi.useFakeTimers();
    vi.stubEnv('DCS_LIVE_MAX_PER_IP', '16');
    const baselineListeners = busListenerCount();
    const baselineTimers = vi.getTimerCount();
    const baselineConnections = activeLiveConnections();
    const ip = '203.0.113.77';

    for (let index = 0; index < 16; index += 1) {
      const stream = openStream({
        hubKey: `test:ip:${index}`,
        token: `token-ip-${index}`,
        ip,
        createHub: () => broadcastOnParty,
      });
      expect(stream).not.toBeNull();
      await expectDisplayReady(stream!.probe);
    }
    expect(activeLiveConnections()).toBe(baselineConnections + 16);
    expect(activeLiveHubs()).toBe(16);
    expect(busListenerCount()).toBe(baselineListeners + 16);
    expect(vi.getTimerCount()).toBe(baselineTimers + 16);

    const refused = openStream({
      hubKey: 'test:ip:refused',
      token: 'token-ip-refused',
      ip,
      createHub: () => broadcastOnParty,
    });
    expect(refused).toBeNull();

    await opened[0].close();
    const reopened = openStream({
      hubKey: 'test:ip:reopened',
      token: 'token-ip-reopened',
      ip,
      createHub: () => broadcastOnParty,
    });
    expect(reopened).not.toBeNull();
    await expectDisplayReady(reopened!.probe);
    expect(activeLiveConnections()).toBe(baselineConnections + 16);

    for (const stream of opened) await stream.close();
    opened.length = 0;
    expect(activeLiveConnections()).toBe(baselineConnections);
    expect(activeLiveHubs()).toBe(0);
    expect(busListenerCount()).toBe(baselineListeners);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('отдаёт адаптеру meta и позволяет адресно отправить changed', async () => {
    const handlers: LiveHubHandlers = {
      onEvent(event, hub) {
        if (event.type !== 'party') return;
        for (const connection of hub.connections) {
          if (connection.meta === 'two') {
            connection.sendChanged({ topics: ['party.meta'] });
          }
        }
      },
    };
    const first = openStream({
      hubKey: 'test:meta',
      token: 'token-meta',
      ip: '203.0.113.41',
      meta: 'one',
      createHub: () => handlers,
    });
    const second = openStream({
      hubKey: 'test:meta',
      token: 'token-meta',
      ip: '203.0.113.42',
      meta: 'two',
      createHub: () => handlers,
    });
    await expectDisplayReady(first!.probe);
    await expectDisplayReady(second!.probe);

    publishChange({ type: 'party', partyId: 'p' });
    expect(await nextEventWithin(first!.probe, 100)).toBeNull();
    expect(await second!.probe.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.meta"]}',
    });
  });

  it('без onHeartbeat ядро само шлёт ping и снимает таймер при закрытии', async () => {
    vi.useFakeTimers();
    const baselineTimers = vi.getTimerCount();
    const stream = openStream({
      hubKey: 'test:heartbeat',
      token: 'token-heartbeat',
      ip: '203.0.113.51',
      createHub: () => ({ onEvent() {} }),
    });
    await expectDisplayReady(stream!.probe);
    expect(vi.getTimerCount()).toBe(baselineTimers + 1);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(await stream!.probe.nextEvent()).toEqual({
      event: 'ping',
      data: '{}',
    });

    await stream!.close();
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });
  it('вызывает onDispose один раз при закрытии последнего соединения', async () => {
    let disposed = 0;
    const stream = openStream({
      hubKey: 'test:dispose',
      token: 'token-dispose',
      ip: '203.0.113.52',
      createHub: () => ({
        onEvent() {},
        onDispose() {
          disposed += 1;
        },
      }),
    });
    await expectDisplayReady(stream!.probe);
    expect(disposed).toBe(0);
    await stream!.close();
    await Promise.resolve();
    expect(disposed).toBe(1);
  });
});
