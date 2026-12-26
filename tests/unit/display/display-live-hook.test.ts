// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDisplayLive } from '@/components/display/use-display-live';
import type { DisplayPayload } from '@/lib/parties/shared';

type Handler = (event: Event) => void;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onerror: Handler | null = null;
  private readonly handlers = new Map<string, Handler[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: Handler): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string): void {
    for (const handler of this.handlers.get(type) ?? []) {
      handler(new Event(type));
    }
  }

  fail(): void {
    this.onerror?.(new Event('error'));
  }

  static reset(): void {
    FakeEventSource.instances = [];
  }
}

const fetchMock = vi.fn();

function response(
  status: number,
  body?: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    json: async () => body,
  } as unknown as Response;
}

function payload(name: string): DisplayPayload {
  return {
    party: { name, systemId: 'test', lastSessionAt: null },
    scene: null,
    partyCards: [],
    initiative: null,
    view: null,
  };
}

function ok(name = 'Live', etag = '"e1"'): Response {
  return response(200, { success: true, display: payload(name) }, { etag });
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 16; index += 1) {
      await Promise.resolve();
    }
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function emit(stream: FakeEventSource, type: string): void {
  act(() => {
    stream.emit(type);
  });
}

function fail(stream: FakeEventSource): void {
  act(() => {
    stream.fail();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
  fetchMock.mockReset();
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (document as unknown as { visibilityState?: string }).visibilityState;
});

describe('useDisplayLive', () => {
  it('первый GET — снапшот, ready включает live и отключает 2,5-секундный опрос', async () => {
    fetchMock.mockResolvedValue(ok('Live'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.payload.party.name).toBe('Live');
    expect(result.current.payloadSnapshot).toBe(true);
    expect(result.current.sync.count).toBe(1);
    expect(result.current.live).toBe(false);

    const stream = FakeEventSource.instances[0];
    expect(stream.url).toBe('/api/display/tok/events');
    emit(stream, 'ready');
    expect(result.current.live).toBe(true);

    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('changed делает условный GET, а 304 не меняет кадр и не пульсирует', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockResolvedValueOnce(ok('Changed', '"e2"'))
      .mockResolvedValueOnce(response(304, undefined, { etag: '"e2"' }));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');

    emit(stream, 'changed');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(second.headers).toEqual({ 'if-none-match': '"e1"' });
    expect(result.current.payload.party.name).toBe('Changed');
    expect(result.current.payloadSnapshot).toBe(false);
    expect(result.current.sync.count).toBe(2);

    emit(stream, 'changed');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const third = fetchMock.mock.calls[2]?.[1] as RequestInit;
    expect(third.headers).toEqual({ 'if-none-match': '"e2"' });
    expect(result.current.payload.party.name).toBe('Changed');
    expect(result.current.payloadSnapshot).toBe(false);
    expect(result.current.sync.count).toBe(2);
  });

  it('коалесит инвалидации: один GET в полёте и один отложенный', async () => {
    let resolveSecond: ((value: Response) => void) | null = null;
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          }),
      )
      .mockResolvedValueOnce(response(304, undefined, { etag: '"e1"' }));
    renderHook(() => useDisplayLive('tok', payload('Initial')));
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');

    emit(stream, 'changed');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    emit(stream, 'changed');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(resolveSecond).not.toBeNull();
    await act(async () => {
      resolveSecond!(response(304, undefined, { etag: '"e1"' }));
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('ошибка SSE включает fallback, а reconnect снова шлёт снапшот', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockResolvedValueOnce(ok('AfterError'))
      .mockResolvedValueOnce(ok('Fallback'))
      .mockResolvedValueOnce(ok('AfterReconnect'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    expect(result.current.live).toBe(true);

    fail(stream);
    await flush();
    expect(result.current.live).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.payloadSnapshot).toBe(true);

    await advance(2500);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.payloadSnapshot).toBe(false);
    expect(result.current.payload.party.name).toBe('Fallback');

    emit(stream, 'ready');
    await flush();
    expect(result.current.live).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(result.current.payloadSnapshot).toBe(true);

    await advance(2500);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('404 закрывает поток и останавливает все таймеры', async () => {
    fetchMock.mockResolvedValueOnce(response(404));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();

    expect(result.current.connection).toBe('gone');
    expect(result.current.live).toBe(false);
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('429 держит паузу Retry-After, потом делает снапшот-сверку', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockResolvedValueOnce(response(429, undefined, { 'retry-after': '2' }))
      .mockResolvedValueOnce(ok('AfterPause', '"e2"'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');

    emit(stream, 'changed');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.connection).toBe('rate_limited');
    expect(result.current.live).toBe(true);

    await advance(1999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.connection).toBe('live');
    expect(result.current.payload.party.name).toBe('AfterPause');
    expect(result.current.payloadSnapshot).toBe(true);
  });

  it('скрытие закрывает поток и таймеры, возврат — новый поток и снапшот', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockResolvedValueOnce(ok('Changed'))
      .mockResolvedValueOnce(ok('AfterReturn', '"e2"'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    const first = FakeEventSource.instances[0];
    emit(first, 'ready');
    emit(first, 'changed');
    await flush();
    expect(result.current.payloadSnapshot).toBe(false);

    act(() => {
      setVisibility('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(first.closed).toBe(true);
    expect(result.current.live).toBe(false);
    await advance(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(result.current.payloadSnapshot).toBe(true);

    emit(FakeEventSource.instances[1], 'ready');
    expect(result.current.live).toBe(true);
  });

  it('online делает немедленный снапшот-GET', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Live'))
      .mockResolvedValueOnce(ok('Changed'))
      .mockResolvedValueOnce(ok('Online', '"e2"'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    emit(stream, 'changed');
    await flush();
    expect(result.current.payloadSnapshot).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.payload.party.name).toBe('Online');
    expect(result.current.payloadSnapshot).toBe(true);

    await advance(2500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('без EventSource экран остаётся на резервном GET', async () => {
    vi.stubGlobal('EventSource', undefined);
    fetchMock.mockResolvedValue(ok('Fallback'));
    const { result } = renderHook(() =>
      useDisplayLive('tok', payload('Initial')),
    );
    await flush();
    expect(result.current.live).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(2500);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.payloadSnapshot).toBe(false);
  });
});
