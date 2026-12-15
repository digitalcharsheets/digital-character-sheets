import http from 'node:http';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createRateLimiter, rateLimitKey } from '@/lib/security/rate-limit';

import {
  cleanupLanEdgeFixture,
  probe,
  runScript,
  startFixture,
  stopRunningFixtures,
  type ProbeBody,
} from '@tests/support/lan-edge-fixture';

/**
 * ─── LANDMARK: LAN EDGE SHIM ──────────────────────────────────────────────
 * `scripts/lan-edge-shim.cjs` — preload для локального edge: в LAN прокси нет,
 * поэтому IP берётся из сокета. Шим патчит глобальный `http`, поэтому каждый
 * сценарий идёт в отдельном процессе `node --require` с фикстурой HTTP-сервера
 * (хелперы — tests/support/lan-edge-fixture.ts).
 *
 * Контракт: в local `x-real-ip` перезаписывается адресом сокета и
 * `x-forwarded-for` исчезает, поэтому разные XFF от одного сокета дают один
 * бакет; в proxy и без env заголовки не трогаются, как за nginx.
 */

afterEach(async () => {
  vi.unstubAllEnvs();
  await stopRunningFixtures();
});

afterAll(() => {
  cleanupLanEdgeFixture();
});

describe('lan-edge-shim.cjs: активация по режиму edge', () => {
  it('local патчит createServer, proxy и без env — не патчит', () => {
    const script = `
      const http = require('node:http');
      const before = http.createServer;
      require(process.env.DCS_LAN_EDGE_SHIM);
      process.stdout.write(JSON.stringify({ patched: before !== http.createServer }));
    `;

    expect(runScript(script)).toEqual({ patched: false });
    expect(runScript(script, { DCS_EDGE: 'proxy' })).toEqual({
      patched: false,
    });
    expect(runScript(script, { DCS_LAN: '1', DCS_EDGE: 'proxy' })).toEqual({
      patched: false,
    });
    expect(runScript(script, { DCS_EDGE: 'local' })).toEqual({
      patched: true,
    });
    expect(runScript(script, { DCS_LAN: '1' })).toEqual({ patched: true });
    // DCS_LAN=1 и DCS_EDGE не proxy/local — эффективный local, как в env.ts.
    expect(runScript(script, { DCS_LAN: '1', DCS_EDGE: 'garbage' })).toEqual({
      patched: true,
    });
  });

  it('нормализует IPv4-mapped адрес и зону интерфейса', () => {
    const script = `
      const { normalizeRemoteAddress } = require(process.env.DCS_LAN_EDGE_SHIM);
      process.stdout.write(JSON.stringify({
        mapped: normalizeRemoteAddress('::ffff:127.0.0.1'),
        mappedZone: normalizeRemoteAddress('::ffff:127.0.0.1%lo'),
        zone: normalizeRemoteAddress('fe80::1%eth0'),
        loopback: normalizeRemoteAddress('::1'),
        plain: normalizeRemoteAddress('10.0.0.5'),
        empty: normalizeRemoteAddress(undefined),
      }));
    `;

    expect(runScript(script)).toEqual({
      mapped: '127.0.0.1',
      mappedZone: '127.0.0.1',
      zone: 'fe80::1',
      loopback: '::1',
      plain: '10.0.0.5',
      empty: '',
    });
  });
});

describe('lan-edge-shim.cjs: HTTP-сервер в дочернем процессе', () => {
  it('DCS_EDGE=local: два XFF от одного сокета дают один x-real-ip и один бакет', async () => {
    const server = await startFixture({ DCS_EDGE: 'local' });
    try {
      const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
      let first: ProbeBody;
      let second: ProbeBody;
      try {
        first = await probe(
          server.port,
          {
            'x-forwarded-for': '203.0.113.10',
            'x-real-ip': '203.0.113.99',
            'x-custom': 'kept',
          },
          agent,
        );
        second = await probe(
          server.port,
          {
            'x-forwarded-for': '198.51.100.20',
            'x-real-ip': '198.51.100.88',
            'x-custom': 'kept',
          },
          agent,
        );
      } finally {
        agent.destroy();
      }

      // Один сокет: shim видит один и тот же remoteAddress.
      expect(first.remotePort).not.toBeNull();
      expect(second.remotePort).toBe(first.remotePort);
      for (const body of [first, second]) {
        expect(body.xRealIp).toBe('127.0.0.1');
        expect(body.normalizedRemote).toBe('127.0.0.1');
        expect(body.forwardedFor).toBeNull();
        // Чужие заголовки шим не трогает.
        expect(body.custom).toBe('kept');
      }

      // Тот же расчёт лимита, что делает приложение: XFF не влияет на ключ.
      vi.stubEnv('DCS_LAN', undefined);
      vi.stubEnv('DCS_EDGE', 'local');
      const keys = [first, second].map((body, index) =>
        rateLimitKey(
          'login',
          new Request('http://localhost/api/auth', {
            headers: {
              'x-real-ip': String(body.xRealIp),
              'x-forwarded-for': index === 0 ? '203.0.113.10' : '198.51.100.20',
            },
          }),
          'hero',
        ),
      );
      expect(new Set(keys)).toEqual(new Set(['login:127.0.0.1:hero']));

      const limiter = createRateLimiter();
      const rule = { limit: 2, windowMs: 60_000 };
      expect(limiter.check(keys[0], rule).allowed).toBe(true);
      expect(limiter.check(keys[1], rule).allowed).toBe(true);
      expect(limiter.check(keys[0], rule).allowed).toBe(false);
    } finally {
      await server.stop();
    }
  });

  it('DCS_LAN=1 без DCS_EDGE включает local', async () => {
    const server = await startFixture({ DCS_LAN: '1' });
    try {
      const body = await probe(server.port, {
        'x-forwarded-for': '203.0.113.10',
      });
      expect(body.xRealIp).toBe('127.0.0.1');
      expect(body.forwardedFor).toBeNull();
    } finally {
      await server.stop();
    }
  });

  it('DCS_LAN=1 + DCS_EDGE=proxy: инъекции нет, XFF и x-real-ip клиента целы', async () => {
    const server = await startFixture({
      DCS_LAN: '1',
      DCS_EDGE: 'proxy',
    });
    try {
      const withBoth = await probe(server.port, {
        'x-forwarded-for': '203.0.113.10',
        'x-real-ip': '198.51.100.1',
      });
      expect(withBoth.forwardedFor).toBe('203.0.113.10');
      expect(withBoth.xRealIp).toBe('198.51.100.1');

      const xffOnly = await probe(server.port, {
        'x-forwarded-for': '203.0.113.11',
      });
      expect(xffOnly.forwardedFor).toBe('203.0.113.11');
      expect(xffOnly.xRealIp).toBeNull();
    } finally {
      await server.stop();
    }
  });

  it('без DCS_EDGE/DCS_LAN (proxy по умолчанию) заголовки не трогаются', async () => {
    const server = await startFixture({});
    try {
      const body = await probe(server.port, {
        'x-forwarded-for': '203.0.113.10',
      });
      expect(body.forwardedFor).toBe('203.0.113.10');
      expect(body.xRealIp).toBeNull();
    } finally {
      await server.stop();
    }
  });

  it('createServer(options, listener) тоже оборачивается', async () => {
    const server = await startFixture({
      DCS_EDGE: 'local',
      DCS_FIXTURE_OPTIONS: '1',
    });
    try {
      const body = await probe(server.port, {
        'x-forwarded-for': '203.0.113.10',
      });
      expect(body.xRealIp).toBe('127.0.0.1');
      expect(body.forwardedFor).toBeNull();
    } finally {
      await server.stop();
    }
  });

  it('повторный require не оборачивает listener дважды', async () => {
    const server = await startFixture({
      DCS_LAN: '1',
      DCS_FIXTURE_REQUIRE_TWICE: '1',
    });
    try {
      const body = await probe(server.port, {
        'x-forwarded-for': '203.0.113.10',
      });
      // Флаг на globalThis: второй require вернул тот же http.createServer.
      expect(body.createServerReused).toBe(true);
      expect(body.xRealIp).toBe('127.0.0.1');
      expect(body.forwardedFor).toBeNull();
    } finally {
      await server.stop();
    }
  });
});
