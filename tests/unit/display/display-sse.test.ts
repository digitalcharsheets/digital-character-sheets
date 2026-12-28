import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revokePartyDisplay } from '@/lib/display';
import { publishChange } from '@/lib/events';

import { useTempDataDir } from '@tests/support';
import {
  activeSseConnections,
  busListenerCount,
  expectDisplayGoneAndClosed,
  expectDisplayReady,
  expectSseChanged,
  nextEventWithin,
  openDisplaySse,
  setupDisplaySse,
} from '@tests/support/display-sse';
import { issueDisplayToken } from '@tests/support/party-display-grants';
import { setupParty } from '@tests/support/party-http';

const DAY_MS = 24 * 60 * 60 * 1000;

type OpenedStream = Awaited<ReturnType<typeof openDisplaySse>>;

let fixture: Awaited<ReturnType<typeof setupDisplaySse>>;
let setup: Awaited<ReturnType<typeof setupParty>>;
let token: string;

beforeEach(async () => {
  const dataDir = useTempDataDir();
  fixture = await setupDisplaySse('display-sse', dataDir);
  setup = fixture.setup;
  token = fixture.token;
});

afterEach(async () => {
  await fixture.cleanup();
  vi.useRealTimers();
});

async function open(ip?: string): Promise<OpenedStream> {
  return fixture.open(ip);
}

async function openWithFakeTimers(): Promise<{
  stream: OpenedStream;
  baselineTimers: number;
}> {
  vi.useFakeTimers();
  const baselineTimers = vi.getTimerCount();
  const stream = await open();
  await expectDisplayReady(stream.probe);
  expect(vi.getTimerCount()).toBe(baselineTimers + 1);
  return { stream, baselineTimers };
}

async function expectAbortedAndClosed(
  stream: OpenedStream,
  baselineTimers: number,
): Promise<void> {
  expect(await stream.probe!.nextEvent()).toBeNull();
  expect(activeSseConnections()).toBe(0);
  expect(busListenerCount()).toBe(0);
  expect(vi.getTimerCount()).toBe(baselineTimers);
}

describe('GET /api/display/<token>/events', () => {
  it('открывает поток с SSE-заголовками и отдаёт retry/ready', async () => {
    const stream = await open();
    expect(stream.response.status).toBe(200);
    expect(stream.response.headers.get('content-type')).toBe(
      'text/event-stream; charset=utf-8',
    );
    expect(stream.response.headers.get('cache-control')).toBe(
      'no-store, no-transform',
    );
    expect(stream.response.headers.get('x-accel-buffering')).toBe('no');
    expect(stream.response.headers.get('x-robots-tag')).toBe(
      'noindex, nofollow, noarchive',
    );
    expect(stream.response.headers.get('referrer-policy')).toBe('no-referrer');
    await expectDisplayReady(stream.probe);

    expect(activeSseConnections()).toBe(1);
    expect(busListenerCount()).toBe(1);
    await stream.close();
    expect(activeSseConnections()).toBe(0);
    expect(busListenerCount()).toBe(0);
  });

  it('невалидный, неизвестный и отозванный токен дают 404 как у GET', async () => {
    const invalid = await openDisplaySse('not-a-token');
    expect(invalid.response.status).toBe(404);
    expect(invalid.response.headers.get('content-type')).toContain(
      'application/json',
    );
    expect(invalid.response.headers.get('cache-control')).toBe(
      'no-store, max-age=0',
    );
    expect(invalid.response.headers.get('x-robots-tag')).toContain('noindex');
    expect(invalid.response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(await invalid.response.json()).toEqual({
      success: false,
      error: 'Display link not found.',
      reason: 'not_found',
    });
    await invalid.close();

    const unknown = await openDisplaySse('AAAA-AAAA-AAAA-AAAA');
    expect(unknown.response.status).toBe(404);
    await unknown.close();

    await revokePartyDisplay(setup.party, setup.gm.uid);
    const revoked = await openDisplaySse(token);
    expect(revoked.response.status).toBe(404);
    await revoked.close();
  });

  it('party-событие своего стола даёт changed без payload, чужой стол молчит', async () => {
    const other = await setupParty('display-sse-other');
    const otherToken = await issueDisplayToken(other.party.id, other.gmCookie);
    const ownStream = await open();
    const otherStream = await openDisplaySse(otherToken);
    fixture.opened.push(otherStream);

    expect(ownStream.response.status).toBe(200);
    expect(otherStream.response.status).toBe(200);
    await expectDisplayReady(ownStream.probe);
    await expectDisplayReady(otherStream.probe);

    publishChange({ type: 'party', partyId: setup.party.id });
    await expectSseChanged(ownStream.probe);

    expect(await nextEventWithin(otherStream.probe!, 250)).toBeNull();
    expect(activeSseConnections()).toBe(1);
  });

  it('отзыв ссылки закрывает поток с gone без ручной публикации', async () => {
    const stream = await open();
    await expectDisplayReady(stream.probe);
    await revokePartyDisplay(setup.party, setup.gm.uid);
    await expectDisplayGoneAndClosed(stream.probe);
  });

  it('heartbeat шлёт ping', async () => {
    const { stream } = await openWithFakeTimers();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await stream.probe!.nextEvent()).toEqual({
      event: 'ping',
      data: '{}',
    });
  });

  it('истечение ссылки закрывает поток на heartbeat', async () => {
    const expiringToken = await issueDisplayToken(
      setup.party.id,
      setup.gmCookie,
      1,
    );
    vi.useFakeTimers();
    vi.setSystemTime(new Date());
    const baselineTimers = vi.getTimerCount();
    const stream = await openDisplaySse(expiringToken);
    fixture.opened.push(stream);
    await expectDisplayReady(stream.probe);

    vi.setSystemTime(new Date(Date.now() + 2 * DAY_MS));
    await vi.advanceTimersByTimeAsync(20_000);
    await expectDisplayGoneAndClosed(stream.probe);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('abort запроса снимает соединение, слушатель и таймер', async () => {
    const { stream, baselineTimers } = await openWithFakeTimers();
    expect(activeSseConnections()).toBe(1);
    expect(busListenerCount()).toBe(1);

    stream.controller.abort();
    await expectAbortedAndClosed(stream, baselineTimers);
  });

  it('два соединения одного токена делят слушатель и heartbeat хаба', async () => {
    vi.useFakeTimers();
    const baselineTimers = vi.getTimerCount();
    const baselineListeners = busListenerCount();
    const first = await open('203.0.113.11');
    const second = await open('203.0.113.12');
    await expectDisplayReady(first.probe);
    await expectDisplayReady(second.probe);

    expect(activeSseConnections()).toBe(2);
    expect(busListenerCount()).toBe(baselineListeners + 1);
    expect(vi.getTimerCount()).toBe(baselineTimers + 1);

    publishChange({ type: 'party', partyId: setup.party.id });
    await expectSseChanged(first.probe);
    await expectSseChanged(second.probe);

    await first.close();
    await second.close();
    expect(activeSseConnections()).toBe(0);
    expect(busListenerCount()).toBe(baselineListeners);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('не оставляет соединений, слушателей и таймеров после 100 открытий', async () => {
    vi.useFakeTimers();
    const baselineTimers = vi.getTimerCount();
    const baselineConnections = activeSseConnections();
    const baselineListeners = busListenerCount();

    for (let index = 0; index < 100; index += 1) {
      // У каждого открытия свой IP: проверяем утечки, не упираясь в лимит
      // 30 открытий/мин на адрес; активных соединений всё равно одно.
      const stream = await open(`203.0.113.${index + 1}`);
      expect(activeSseConnections()).toBe(baselineConnections + 1);
      expect(busListenerCount()).toBe(baselineListeners + 1);
      expect(vi.getTimerCount()).toBe(baselineTimers + 1);

      await stream.close();
      expect(activeSseConnections()).toBe(baselineConnections);
      expect(busListenerCount()).toBe(baselineListeners);
      expect(vi.getTimerCount()).toBe(baselineTimers);
    }
  });
});
