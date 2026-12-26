import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTempDataDir } from '@tests/support';
import {
  activeSseConnections,
  openDisplaySse,
  setupDisplaySse,
} from '@tests/support/display-sse';

let fixture: Awaited<ReturnType<typeof setupDisplaySse>>;
let token: string;

beforeEach(async () => {
  const dataDir = useTempDataDir();
  fixture = await setupDisplaySse('display-sse-limits', dataDir);
  token = fixture.token;
});

afterEach(async () => {
  await fixture.cleanup();
});

describe('лимиты SSE-потока экрана', () => {
  it('отдельный лимит открытий: 31-я попытка с того же IP получает 429', async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await openDisplaySse('not-a-token');
      expect(response.response.status).toBe(404);
      await response.close();
    }

    const limited = await openDisplaySse('not-a-token');
    expect(limited.response.status).toBe(429);
    expect(Number(limited.response.headers.get('retry-after'))).toBeGreaterThan(
      0,
    );
    await limited.close();
    expect(activeSseConnections()).toBe(0);
  });

  it('пятое активное соединение с тем же токеном получает 429, после закрытия место освобождается', async () => {
    for (let index = 0; index < 4; index += 1) {
      const stream = await fixture.open();
      expect(stream.response.status).toBe(200);
    }

    const refused = await openDisplaySse(token);
    expect(refused.response.status).toBe(429);
    expect(refused.response.headers.get('retry-after')).toBe('1');
    await refused.close();

    await fixture.opened[0].close();
    const replaced = await fixture.open();
    expect(replaced.response.status).toBe(200);

    await Promise.all(fixture.opened.map((stream) => stream.close()));
    expect(activeSseConnections()).toBe(0);
  });

  it('реестр соединений общий для перезагруженной копии модуля (HMR)', async () => {
    for (let index = 0; index < 4; index += 1) {
      const stream = await fixture.open();
      expect(stream.response.status).toBe(200);
    }
    expect(activeSseConnections()).toBe(4);

    vi.resetModules();
    const fresh = await import('@/lib/display');
    const request = new Request(
      `http://localhost/api/display/${token}/events`,
      {
        headers: {
          'x-real-ip': '203.0.113.10',
          'x-forwarded-for': '203.0.113.10',
        },
      },
    );
    const refused = await fresh.handleDisplayEventStream(
      request,
      Promise.resolve({ token }),
    );
    expect(refused.status).toBe(429);
    await refused.body?.cancel();
    expect(activeSseConnections()).toBe(4);
  });
});
