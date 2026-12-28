import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { publishChange } from '@/lib/events';
import { PARTY_TOPICS } from '@/lib/parties/topics';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { useTempDataDir } from '@tests/support';
import {
  activeLiveConnections,
  activeLiveHubs,
  busListenerCount,
  nextEventWithin,
} from '@tests/support/display-sse';
import {
  expectPartyReady,
  openPartySse,
  setupPartySse,
} from '@tests/support/party-sse';

let fixture: Awaited<ReturnType<typeof setupPartySse>>;

beforeEach(async () => {
  fixture = await setupPartySse('party-sse-limits', useTempDataDir());
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fixture.cleanup();
});

describe('GET /api/parties/<id>/events: лимиты и коалессинг', () => {
  it('держит предел на пользователя', async () => {
    vi.stubEnv('DCS_LIVE_MAX_PER_USER', '1');
    vi.stubEnv('DCS_LIVE_MAX_PER_PARTY', '10');
    vi.stubEnv('DCS_LIVE_MAX_PER_IP', '10');
    const first = await fixture.open('gm');
    await expectPartyReady(first.probe);
    const second = await fixture.open('gm', '203.0.113.220');
    expect(second.response.status).toBe(429);
    expect(second.probe).toBeNull();
    expect(second.response.headers.get('retry-after')).toBe('1');
  });

  it('держит предел на стол', async () => {
    vi.stubEnv('DCS_LIVE_MAX_PER_PARTY', '1');
    vi.stubEnv('DCS_LIVE_MAX_PER_USER', '10');
    vi.stubEnv('DCS_LIVE_MAX_PER_IP', '10');
    const first = await fixture.open('gm');
    await expectPartyReady(first.probe);
    const second = await fixture.open('playerA', '203.0.113.221');
    expect(second.response.status).toBe(429);
    expect(second.probe).toBeNull();
  });

  it('держит общий предел процесса', async () => {
    vi.stubEnv('DCS_LIVE_MAX_TOTAL', '1');
    vi.stubEnv('DCS_LIVE_MAX_PER_PARTY', '10');
    vi.stubEnv('DCS_LIVE_MAX_PER_USER', '10');
    vi.stubEnv('DCS_LIVE_MAX_PER_IP', '10');
    const first = await fixture.open('gm');
    await expectPartyReady(first.probe);
    const second = await fixture.open('playerA', '203.0.113.222');
    expect(second.response.status).toBe(429);
    expect(second.probe).toBeNull();
  });

  it('собирает темы двух событий в один changed', async () => {
    const gm = await fixture.open('gm');
    await expectPartyReady(gm.probe);
    const partyId = fixture.setup.party.id;
    publishChange({
      type: 'party',
      partyId,
      topics: [PARTY_TOPICS.notes],
    });
    publishChange({
      type: 'party',
      partyId,
      topics: [PARTY_TOPICS.journal],
    });
    expect(await gm.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.journal","party.notes"]}',
    });
    expect(await nextEventWithin(gm.probe!, 150)).toBeNull();
  });

  it('ограничивает частоту открытий: 31-я попытка получает 429', async () => {
    resetAuthRateLimits();
    const cookie = fixture.cookie('gm');
    const ip = '203.0.113.240';
    for (let index = 0; index < 30; index += 1) {
      const opened = await openPartySse({
        cookie,
        partyId: 'p_AAAAAAAAAA',
        ip,
      });
      expect(opened.response.status).toBe(404);
      await opened.close();
    }
    const limited = await openPartySse({
      cookie,
      partyId: 'p_AAAAAAAAAA',
      ip,
    });
    expect(limited.response.status).toBe(429);
    expect(limited.response.headers.get('retry-after')).toBeTruthy();
    await limited.close();
  });

  it('после закрытия обоих потоков не остаётся соединений и слушателей', async () => {
    const connections = activeLiveConnections();
    const hubs = activeLiveHubs();
    const listeners = busListenerCount();
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);
    expect(activeLiveHubs()).toBe(hubs + 1);
    expect(busListenerCount()).toBe(listeners + 1);

    await gm.close();
    await player.close();
    expect(activeLiveConnections()).toBe(connections);
    expect(activeLiveHubs()).toBe(hubs);
    expect(busListenerCount()).toBe(listeners);
  });
});
