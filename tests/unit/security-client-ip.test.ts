import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clientIpFromRequest,
  createRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * Лимиты доверяют заголовкам только в proxy-режиме: за nginx XFF
 * перезаписывает прокси. В local прокси нет, IP ставит lan-edge-shim из
 * сокета, а поддельный XFF не должен выбирать бакет.
 */

function request(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/auth', {
    method: 'POST',
    headers,
  });
}

function setEdge(env: { DCS_LAN?: string; DCS_EDGE?: string }): void {
  vi.stubEnv('DCS_LAN', env.DCS_LAN);
  vi.stubEnv('DCS_EDGE', env.DCS_EDGE);
}

beforeEach(() => {
  // Режим edge задаёт тест, а не окружение воркера.
  setEdge({});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('IP клиента и ключ лимитера', () => {
  it('складывает ключ из действия, последнего IP и нормализованного логина', () => {
    const value = request({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' });

    // Последний адрес дописывает прокси; первый клиент подделывает.
    expect(clientIpFromRequest(value)).toBe('10.0.0.1');
    expect(rateLimitKey('login', value, '  Hero@Example.com ')).toBe(
      'login:10.0.0.1:hero@example.com',
    );

    const realIp = request({ 'x-real-ip': '198.51.100.9' });
    expect(clientIpFromRequest(realIp)).toBe('198.51.100.9');

    const anonymous = request();
    expect(clientIpFromRequest(anonymous)).toBe('unknown');
    expect(rateLimitKey('exists', anonymous)).toBe('exists:unknown:');
  });

  it('ротация клиентской части XFF не меняет ключ, пока последний хоп фиксирован', () => {
    const keys = new Set<string>();
    for (let i = 1; i <= 12; i += 1) {
      const value = request({
        'x-forwarded-for': `203.0.113.${i}, 198.51.100.7`,
      });
      keys.add(clientIpFromRequest(value));
    }
    expect([...keys]).toEqual(['198.51.100.7']);
  });

  it('битый последний адрес не откатывается к клиентскому значению слева', () => {
    const forged = request({
      'x-forwarded-for': '203.0.113.9, not-an-ip',
    });
    expect(clientIpFromRequest(forged)).toBe('unknown');

    const ipv6 = request({ 'x-forwarded-for': '2001:db8::1' });
    expect(clientIpFromRequest(ipv6)).toBe('2001:db8::1');

    const bracketed = request({ 'x-forwarded-for': '[2001:db8::2]' });
    expect(clientIpFromRequest(bracketed)).toBe('2001:db8::2');

    const brokenRealIp = request({ 'x-real-ip': 'not-an-ip' });
    expect(clientIpFromRequest(brokenRealIp)).toBe('unknown');
  });
});

describe('режим proxy (по умолчанию и явный)', () => {
  it('без DCS_EDGE/DCS_LAN читает последний хоп XFF и x-real-ip', () => {
    const forwarded = request({
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      'x-real-ip': '198.51.100.9',
    });
    expect(clientIpFromRequest(forwarded)).toBe('10.0.0.1');

    const onlyRealIp = request({ 'x-real-ip': '198.51.100.9' });
    expect(clientIpFromRequest(onlyRealIp)).toBe('198.51.100.9');
  });

  it('DCS_EDGE=proxy перекрывает DCS_LAN=1', () => {
    setEdge({ DCS_LAN: '1', DCS_EDGE: 'proxy' });

    const value = request({
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      'x-real-ip': '198.51.100.9',
    });
    expect(clientIpFromRequest(value)).toBe('10.0.0.1');
    expect(clientIpFromRequest(request({ 'x-real-ip': '198.51.100.9' }))).toBe(
      '198.51.100.9',
    );
  });
});

describe('режим local: IP только из x-real-ip', () => {
  it('DCS_EDGE=local полностью игнорирует XFF', () => {
    setEdge({ DCS_EDGE: 'local' });

    // Поддельный, но валидный XFF не даёт IP: заголовка от сокета нет.
    expect(
      clientIpFromRequest(request({ 'x-forwarded-for': '203.0.113.7' })),
    ).toBe('unknown');
    expect(
      clientIpFromRequest(
        request({ 'x-forwarded-for': '203.0.113.7, not-an-ip' }),
      ),
    ).toBe('unknown');

    // x-real-ip ставит shim из сокета; XFF при этом не учитывается.
    const withBoth = request({
      'x-real-ip': '198.51.100.7',
      'x-forwarded-for': '203.0.113.99',
    });
    expect(clientIpFromRequest(withBoth)).toBe('198.51.100.7');

    // Битый x-real-ip — fail-closed, а не откат к XFF.
    const broken = request({
      'x-real-ip': 'not-an-ip',
      'x-forwarded-for': '203.0.113.99',
    });
    expect(clientIpFromRequest(broken)).toBe('unknown');
  });

  it('DCS_LAN=1 без явного DCS_EDGE включает local', () => {
    setEdge({ DCS_LAN: '1' });

    const value = request({
      'x-forwarded-for': '203.0.113.7',
      'x-real-ip': '198.51.100.7',
    });
    expect(clientIpFromRequest(value)).toBe('198.51.100.7');
    expect(
      clientIpFromRequest(request({ 'x-forwarded-for': '203.0.113.7' })),
    ).toBe('unknown');
  });

  it('DCS_LAN=0 без DCS_EDGE остаётся proxy', () => {
    setEdge({ DCS_LAN: '0' });

    const value = request({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' });
    expect(clientIpFromRequest(value)).toBe('10.0.0.1');
  });

  it('разные XFF от одного сокета дают один ключ и один бакет', () => {
    setEdge({ DCS_EDGE: 'local' });
    const limiter = createRateLimiter();
    const rule = { limit: 2, windowMs: 60_000 };

    const keys = ['203.0.113.10', '198.51.100.20', '192.0.2.30'].map((xff) =>
      rateLimitKey(
        'login',
        request({
          // Оба запроса пришли с одного сокета: shim ставит один x-real-ip.
          'x-real-ip': '198.51.100.7',
          'x-forwarded-for': xff,
        }),
        'hero',
      ),
    );

    expect(new Set(keys)).toEqual(new Set(['login:198.51.100.7:hero']));
    expect(limiter.check(keys[0], rule).allowed).toBe(true);
    expect(limiter.check(keys[1], rule).allowed).toBe(true);
    expect(limiter.check(keys[2], rule).allowed).toBe(false);
  });
});
