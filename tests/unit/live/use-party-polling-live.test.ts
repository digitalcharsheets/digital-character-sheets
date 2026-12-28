// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { usePartyPolling } from '@/hooks/use-party-polling';

import { FakeEventSource } from '@tests/support/fake-event-source';
import {
  advance,
  emit,
  fetchMock,
  flush,
  installLiveClientHarness,
  response,
} from '@tests/support/live-client-harness';

installLiveClientHarness();

function ok(value = 1, etag = '"e1"'): Response {
  return response(200, { value }, { etag });
}

function live(party = 'p_AAAAAAAAAA') {
  return {
    streamUrl: `/api/parties/${party}/events`,
    topics: ['party.meta'],
  };
}

async function mountLive(): Promise<FakeEventSource> {
  renderHook(() =>
    usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
      intervalMs: 4000,
      live: live(),
    }),
  );
  await flush();
  const stream = FakeEventSource.instances[0];
  emit(stream, 'ready');
  return stream;
}

describe('usePartyPolling: общий live-поток и fallback', () => {
  it('один EventSource на два ресурса; темы фильтруют перечитывание', async () => {
    fetchMock.mockResolvedValue(ok());
    const { result } = renderHook(() => ({
      meta: usePartyPolling<{ value: number }>(
        '/api/parties/p_AAAAAAAAAA/card',
        { intervalMs: 4000, live: live() },
      ),
      roster: usePartyPolling<{ value: number }>(
        '/api/parties/p_AAAAAAAAAA/characters',
        {
          intervalMs: 4000,
          live: {
            streamUrl: '/api/parties/p_AAAAAAAAAA/events',
            topics: ['party.roster'],
          },
        },
      ),
    }));
    await flush();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    emit(stream, 'changed', JSON.stringify({ topics: ['party.meta'] }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.meta.data).toEqual({ value: 1 });
  });

  it('пока live, 4-секундный GET не идёт; changed делает условный GET', async () => {
    fetchMock.mockResolvedValue(ok());
    const { result } = renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 4000,
        live: live(),
      }),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    await advance(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    emit(stream, 'changed', JSON.stringify({ topics: ['party.meta'] }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(init.headers).toEqual({ 'if-none-match': '"e1"' });

    emit(stream, 'ping');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
  });

  it('коалесит changed во время запроса в полёте', async () => {
    let resolveSecond: ((value: Response) => void) | null = null;
    fetchMock
      .mockResolvedValueOnce(ok())
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          }),
      )
      .mockResolvedValueOnce(response(304));
    const stream = await mountLive();
    emit(stream, 'changed', JSON.stringify({ topics: ['party.meta'] }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    emit(stream, 'changed', JSON.stringify({ topics: ['party.meta'] }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveSecond!(ok());
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('обрыв потока возвращает 4-секундный опрос', async () => {
    fetchMock.mockResolvedValue(ok());
    renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 4000,
        live: live(),
      }),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    act(() => stream.fail());
    await advance(4000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('после ошибки готовый reconnect просит снапшот один раз', async () => {
    fetchMock.mockResolvedValue(ok());
    renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 60_000,
        live: live(),
      }),
    );
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    act(() => stream.fail());
    await advance(3000);
    const reopened = FakeEventSource.instances[1];
    emit(reopened, 'ready');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('скрытая вкладка закрывает поток и не опрашивает; возврат делает GET', async () => {
    fetchMock.mockResolvedValue(ok());
    renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 4000,
        live: live(),
      }),
    );
    let visibility: 'visible' | 'hidden' = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    await flush();
    const stream = FakeEventSource.instances[0];
    emit(stream, 'ready');
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(stream.closed).toBe(true);
    await advance(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it.each([401, 403, 404])(
    'терминальный %i останавливает опрос и снимает подписку',
    async (status) => {
      fetchMock.mockResolvedValue(response(status));
      const unauthorized = vi.fn();
      const { result } = renderHook(() =>
        usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
          intervalMs: 4000,
          live: live(),
          onUnauthorized: unauthorized,
        }),
      );
      await flush();
      expect(result.current.status).toBe(
        status === 401
          ? 'unauthorized'
          : status === 403
            ? 'forbidden'
            : 'not_found',
      );
      expect(FakeEventSource.instances[0].closed).toBe(true);
      if (status === 401) expect(unauthorized).toHaveBeenCalledTimes(1);
      await advance(12_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('429 уважает Retry-After и не долбит поток', async () => {
    fetchMock
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(response(429, undefined, { 'retry-after': '30' }))
      .mockResolvedValueOnce(ok());
    const stream = await mountLive();
    emit(stream, 'changed', JSON.stringify({ topics: ['party.meta'] }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stream.closed).toBe(true);
    await advance(29_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1000);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('раз в 60 секунд делает safety-GET, но не чаще', async () => {
    fetchMock.mockResolvedValue(ok());
    renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 4000,
        live: live(),
      }),
    );
    await flush();
    emit(FakeEventSource.instances[0], 'ready');
    await advance(59_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('unmount закрывает поток и не оставляет опрос', async () => {
    fetchMock.mockResolvedValue(ok());
    const { unmount } = renderHook(() =>
      usePartyPolling<{ value: number }>('/api/parties/p_AAAAAAAAAA/card', {
        intervalMs: 4000,
        live: live(),
      }),
    );
    await flush();
    expect(FakeEventSource.instances).toHaveLength(1);
    unmount();
    expect(FakeEventSource.instances[0].closed).toBe(true);
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('ping и 304 не вызывают лишних перерисовок', async () => {
    let renders = 0;
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValueOnce(response(304));
    renderHook(() => {
      renders += 1;
      return usePartyPolling<{ value: number }>(
        '/api/parties/p_AAAAAAAAAA/card',
        { intervalMs: 4000, live: live() },
      );
    });
    await flush();
    const initialRenders = renders;
    emit(FakeEventSource.instances[0], 'ready');
    await flush();
    expect(renders).toBe(initialRenders);

    emit(
      FakeEventSource.instances[0],
      'changed',
      JSON.stringify({ topics: ['party.meta'] }),
    );
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(renders).toBe(initialRenders);
  });
});
