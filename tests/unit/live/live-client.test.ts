// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  noteLiveRateLimit,
  parseRetryAfterMs,
  subscribeLive,
  type LiveChange,
  type LiveClientStatus,
  type LiveSubscription,
} from '@/lib/live/client';

import { FakeEventSource } from '@tests/support/fake-event-source';

const opened: LiveSubscription[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  for (const subscription of opened.splice(0)) subscription.unsubscribe();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (document as unknown as { visibilityState?: string }).visibilityState;
});

function subscribe(
  url: string,
  topics: string[],
): {
  subscription: LiveSubscription;
  changes: LiveChange[];
  statuses: LiveClientStatus[];
} {
  const changes: LiveChange[] = [];
  const statuses: LiveClientStatus[] = [];
  const subscription = subscribeLive(url, {
    topics,
    onChange: (change) => changes.push(change),
    onStatus: (status) => statuses.push(status),
  });
  opened.push(subscription);
  return { subscription, changes, statuses };
}

describe('live client: один поток на URL и темы', () => {
  it('делит EventSource между подписчиками и раздаёт changed по темам', () => {
    const first = subscribe('/api/parties/p_AAAAAAAAAA/events', ['party.meta']);
    const second = subscribe('/api/parties/p_AAAAAAAAAA/events', [
      'party.roster',
    ]);
    expect(FakeEventSource.instances).toHaveLength(1);
    const stream = FakeEventSource.instances[0];
    stream.emit('ready');
    expect(first.statuses).toEqual(['live']);
    expect(second.statuses).toEqual(['live']);

    stream.emit(
      'changed',
      JSON.stringify({
        topics: ['party.meta'],
        revisions: { 'party.meta': 3 },
      }),
    );
    expect(first.changes).toEqual([
      { topics: ['party.meta'], revisions: { 'party.meta': 3 } },
    ]);
    expect(second.changes).toEqual([]);

    second.subscription.updateTopics(['party.meta']);
    stream.emit('changed', JSON.stringify({ topics: ['party.meta'] }));
    expect(second.changes).toHaveLength(1);
    expect(FakeEventSource.instances).toHaveLength(1);

    first.subscription.unsubscribe();
    expect(stream.closed).toBe(false);
    second.subscription.unsubscribe();
    expect(stream.closed).toBe(true);
  });

  it('закрывает поток при скрытии, возвращает с новым source и без лишнего снапшота', () => {
    const first = subscribe('/api/parties/p_AAAAAAAAAB/events', ['party.meta']);
    const stream = FakeEventSource.instances[0];
    stream.emit('ready');
    first.statuses.length = 0;

    let visibility: 'visible' | 'hidden' = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(stream.closed).toBe(true);
    expect(first.statuses).toEqual(['fallback']);

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    const reopened = FakeEventSource.instances[1];
    expect(reopened).toBeDefined();
    reopened.emit('ready');
    expect(first.statuses.at(-1)).toBe('live');
    expect(first.statuses.at(-1)).toBe('live');
    expect(first.statuses).not.toContain('gone');
  });

  it('после ошибки уходит в fallback, делает backoff и просит снапшот при reconnect', () => {
    const first = subscribe('/api/parties/p_AAAAAAAAAC/events', ['party.meta']);
    const stream = FakeEventSource.instances[0];
    stream.emit('ready');
    stream.fail();
    expect(stream.closed).toBe(true);
    expect(first.statuses.at(-1)).toBe('fallback');

    vi.advanceTimersByTime(2999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    FakeEventSource.instances[1].emit('ready');
    expect(first.statuses.at(-1)).toBe('live');
  });

  it('честно ждёт Retry-After, не открывая поток раньше срока', () => {
    subscribe('/api/parties/p_AAAAAAAAAD/events', ['party.meta']);
    FakeEventSource.instances[0].emit('ready');
    noteLiveRateLimit('/api/parties/p_AAAAAAAAAD/events', 5000);
    expect(FakeEventSource.instances[0].closed).toBe(true);
    vi.advanceTimersByTime(4999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(parseRetryAfterMs('7', 1000)).toBe(7000);
    expect(parseRetryAfterMs('bad', 1000)).toBe(1000);
  });

  it('gone закрывает поток и больше не переподключается', () => {
    const first = subscribe('/api/parties/p_AAAAAAAAAE/events', ['party.meta']);
    FakeEventSource.instances[0].emit('gone');
    expect(first.statuses.at(-1)).toBe('gone');
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
