import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revokePartyDisplay } from '@/lib/display';
import { publishChange } from '@/lib/events';

import { useTempDataDir } from '@tests/support';
import {
  activeSseConnections,
  busListenerCount,
  nextEventWithin,
  openDisplaySse,
  setupDisplaySse,
  type SseProbe,
} from '@tests/support/display-sse';
import { issueDisplayToken } from '@tests/support/party-display-grants';
import { setupParty } from '@tests/support/party-http';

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

async function open(): Promise<OpenedStream> {
  return fixture.open();
}

async function expectReady(probe: SseProbe | null): Promise<void> {
  expect(probe).not.toBeNull();
  expect(await probe!.nextFrame()).toEqual({
    retry: '3000',
    event: null,
    data: null,
  });
  expect(await probe!.nextEvent()).toEqual({ event: 'ready', data: '{}' });
}

async function openWithFakeTimers(): Promise<{
  stream: OpenedStream;
  baselineTimers: number;
}> {
  vi.useFakeTimers();
  const baselineTimers = vi.getTimerCount();
  const stream = await open();
  await expectReady(stream.probe);
  expect(vi.getTimerCount()).toBe(baselineTimers + 1);
  return { stream, baselineTimers };
}

async function expectGoneAndClosed(stream: OpenedStream): Promise<void> {
  expect(await stream.probe!.nextEvent()).toEqual({
    event: 'gone',
    data: '{}',
  });
  expect(await stream.probe!.nextEvent()).toBeNull();
  expect(activeSseConnections()).toBe(0);
  expect(busListenerCount()).toBe(0);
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
    await expectReady(stream.probe);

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
    await expectReady(ownStream.probe);
    await expectReady(otherStream.probe);

    publishChange({ type: 'party', partyId: setup.party.id });
    expect(await ownStream.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{}',
    });

    expect(await nextEventWithin(otherStream.probe!, 250)).toBeNull();
    expect(activeSseConnections()).toBe(1);
  });

  it('отзыв ссылки по party-событию закрывает поток с gone', async () => {
    const stream = await open();
    await expectReady(stream.probe);
    await revokePartyDisplay(setup.party, setup.gm.uid);
    publishChange({ type: 'party', partyId: setup.party.id });

    await expectGoneAndClosed(stream);
  });

  it('heartbeat шлёт ping и перепроверяет отозванную ссылку', async () => {
    const { stream, baselineTimers } = await openWithFakeTimers();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(await stream.probe!.nextEvent()).toEqual({
      event: 'ping',
      data: '{}',
    });

    await revokePartyDisplay(setup.party, setup.gm.uid);
    await vi.advanceTimersByTimeAsync(20_000);
    await expectGoneAndClosed(stream);
    expect(vi.getTimerCount()).toBe(baselineTimers);
  });

  it('abort запроса снимает соединение, слушатель и таймер', async () => {
    const { stream, baselineTimers } = await openWithFakeTimers();
    expect(activeSseConnections()).toBe(1);
    expect(busListenerCount()).toBe(1);

    stream.controller.abort();
    await expectAbortedAndClosed(stream, baselineTimers);
  });

  it('не оставляет соединений, слушателей и таймеров после серии открытий', async () => {
    vi.useFakeTimers();
    const baselineTimers = vi.getTimerCount();
    const baselineConnections = activeSseConnections();
    const baselineListeners = busListenerCount();

    for (let index = 0; index < 5; index += 1) {
      const stream = await open();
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
