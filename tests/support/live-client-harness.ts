import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

import { FakeEventSource } from './fake-event-source';

export const fetchMock = vi.fn();

export function response(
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

/** Общий jsdom-харнесс SSE-клиента: fake timers, поток, fetch и уборка. */
export function installLiveClientHarness(): void {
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
    delete (document as unknown as { visibilityState?: string })
      .visibilityState;
  });
}

export async function flush(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  });
}

export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

export function emit(
  stream: FakeEventSource,
  type: string,
  data?: string,
): void {
  act(() => {
    stream.emit(type, data);
  });
}

export function fail(stream: FakeEventSource): void {
  act(() => {
    stream.fail();
  });
}

export function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
}
