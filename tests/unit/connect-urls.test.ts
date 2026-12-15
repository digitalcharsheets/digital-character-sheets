import { describe, expect, it } from 'vitest';

import { pickLanAddresses } from '@/lib/connect/addresses';
import { resolveConnectUrls } from '@/lib/connect/connect-urls';
import { qrSvgDataUrl } from '@/lib/qr-svg';

/**
 * ─── LANDMARK: CONNECT URLS TESTS ──────────────────────────────────────────
 * Страница `/connect` обязана вести телефон на LAN-адрес, а не на
 * `localhost`: QR строится из серверного списка интерфейсов, порт и схема
 * берутся из запроса. Здесь проверяются фильтр (только RFC1918 + link-local,
 * loopback/публичные/IPv6 мимо), порядок (link-local последним), приоритет
 * Host → PORT → порт по умолчанию, схема из `X-Forwarded-Proto`, override
 * `DCS_CONNECT_URL` и то, что QR кодирует именно LAN-URL.
 */

const iface = (
  address: string,
  family: string | number = 'IPv4',
  internal = false,
) => ({ address, family, internal });

function resolve({
  headers = {},
  env = {},
  interfaces = {},
}: Partial<Parameters<typeof resolveConnectUrls>[0]> = {}) {
  return resolveConnectUrls({ headers, env, interfaces });
}

const lan = {
  eth0: [iface('192.168.1.10')],
  docker0: [iface('172.17.0.1')],
  wlan0: [iface('169.254.5.6')],
};

describe('LAN-адреса: фильтр и порядок', () => {
  it('оставляет только RFC1918 и link-local IPv4', () => {
    const kindOf = (address: string) =>
      pickLanAddresses({ eth0: [iface(address)] })[0]?.kind ?? null;

    expect(kindOf('10.0.0.5')).toBe('private');
    expect(kindOf('172.16.0.1')).toBe('private');
    expect(kindOf('172.31.255.254')).toBe('private');
    expect(kindOf('192.168.1.10')).toBe('private');
    expect(kindOf('169.254.10.20')).toBe('link-local');

    for (const excluded of [
      '127.0.0.1',
      '8.8.8.8',
      '172.15.0.1',
      '172.32.0.1',
      '169.253.1.1',
      '0.0.0.0',
      '255.255.255.255',
      '::1',
      'fe80::1',
      '192.168.1',
      '192.168.1.256',
      '192.168.01.1',
      'not-an-ip',
    ]) {
      expect(kindOf(excluded), excluded).toBeNull();
    }
  });

  it('исключает internal, IPv6 и публичные; link-local идёт последним', () => {
    const picked = pickLanAddresses({
      lo: [iface('127.0.0.1', 'IPv4', true)],
      eth0: [
        iface('192.168.1.10'),
        iface('169.254.5.6'),
        iface('8.8.8.8'),
        iface('fe80::1', 'IPv6'),
        iface('10.0.0.7'),
      ],
      wlan0: [iface('192.168.1.10'), iface('172.20.0.3')],
    });

    expect(picked).toEqual([
      { address: '192.168.1.10', kind: 'private' },
      { address: '10.0.0.7', kind: 'private' },
      { address: '172.20.0.3', kind: 'private' },
      { address: '169.254.5.6', kind: 'link-local' },
    ]);
  });

  it('поддерживает family числом (старые версии Node)', () => {
    expect(pickLanAddresses({ eth0: [iface('192.168.0.5', 4)] })).toEqual([
      { address: '192.168.0.5', kind: 'private' },
    ]);
  });
});

describe('URL из Host/PORT/схемы', () => {
  it('строит LAN-URL из Host и PORT; localhost, публичные и IPv6 не попадают', () => {
    const result = resolve({
      headers: { host: 'localhost:3000' },
      env: { PORT: '3000' },
      interfaces: {
        ...lan,
        lo: [iface('127.0.0.1', 'IPv4', true)],
        pub: [iface('203.0.113.5')],
        v6: [iface('fd00::1', 'IPv6')],
      },
    });

    expect(result.source).toBe('lan');
    expect(result.urls).toEqual([
      { url: 'http://192.168.1.10:3000', kind: 'lan' },
      { url: 'http://172.17.0.1:3000', kind: 'lan' },
      { url: 'http://169.254.5.6:3000', kind: 'link-local' },
    ]);
    expect(result.loopbackUrl).toBe('http://localhost:3000');
    expect(result.urls.some((item) => item.url.includes('localhost'))).toBe(
      false,
    );
  });

  it('порт из Host важнее PORT; без Host берётся PORT; иначе порт схемы', () => {
    expect(
      resolve({
        headers: { host: '192.168.1.10:4100' },
        env: { PORT: '3000' },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('http://192.168.1.10:4100');

    expect(
      resolve({
        headers: { host: 'localhost' },
        env: { PORT: '3123' },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('http://192.168.1.10:3123');

    // Порт 80 по умолчанию канонизируется без `:80`.
    expect(resolve({ interfaces: lan }).urls[0].url).toBe(
      'http://192.168.1.10',
    );
  });

  it('схема берётся из X-Forwarded-Proto, HTTPS-порт сохраняется', () => {
    expect(
      resolve({
        headers: { host: '192.168.1.10', forwardedProto: 'https, http' },
        env: { PORT: '3443' },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('https://192.168.1.10:3443');

    expect(
      resolve({
        headers: { host: '192.168.1.10:443', forwardedProto: 'https' },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('https://192.168.1.10');

    expect(
      resolve({
        headers: { host: '192.168.1.10:3000', forwardedProto: 'gopher' },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('http://192.168.1.10:3000');
  });

  it('X-Forwarded-Host важнее Host (порт, который видит браузер за прокси)', () => {
    expect(
      resolve({
        headers: {
          host: '127.0.0.1:3000',
          forwardedHost: '192.168.1.10:3001',
        },
        interfaces: lan,
      }).urls[0].url,
    ).toBe('http://192.168.1.10:3001');
  });

  it('без LAN-адресов возвращает только loopback-подсказку', () => {
    const result = resolve({
      headers: { host: 'localhost:3000' },
      interfaces: {
        lo: [iface('127.0.0.1', 'IPv4', true)],
        pub: [iface('8.8.8.8')],
      },
    });

    expect(result.urls).toEqual([]);
    expect(result.source).toBe('none');
    expect(result.loopbackUrl).toBe('http://localhost:3000');
  });

  it('только link-local попадает в список с видом link-local', () => {
    const result = resolve({
      headers: { host: '192.168.1.10:3000' },
      interfaces: { eth0: [iface('169.254.5.6')] },
    });

    expect(result.urls).toEqual([
      { url: 'http://169.254.5.6:3000', kind: 'link-local' },
    ]);
  });
});

describe('DCS_CONNECT_URL: override для тестов и нестандартной сети', () => {
  it('разбирает один и несколько http(s)-адресов через запятую/пробел', () => {
    expect(
      resolve({
        env: { DCS_CONNECT_URL: 'http://192.168.1.20:3000' },
        interfaces: lan,
      }).urls,
    ).toEqual([{ url: 'http://192.168.1.20:3000', kind: 'override' }]);

    const multiple = resolve({
      env: {
        DCS_CONNECT_URL:
          'http://a.local:3000, https://b.example/connect  http://a.local:3000',
      },
      interfaces: lan,
    });
    expect(multiple.source).toBe('override');
    expect(multiple.urls).toEqual([
      { url: 'http://a.local:3000', kind: 'override' },
      { url: 'https://b.example/connect', kind: 'override' },
    ]);
  });

  it('игнорирует не http(s)-значения, мусор и пустую строку', () => {
    for (const raw of ['ftp://host:21 javascript:alert(1) not-a-url', '']) {
      const result = resolve({
        headers: { host: 'localhost:3000' },
        env: { DCS_CONNECT_URL: raw },
        interfaces: lan,
      });
      // Валидных override нет — работает обычный LAN-список.
      expect(result.source, raw).toBe('lan');
      expect(result.urls[0].url).toBe('http://192.168.1.10:3000');
    }
  });

  it('override важнее интерфейсов, но loopback-подсказка остаётся', () => {
    const result = resolve({
      headers: { host: 'localhost:3000' },
      env: { DCS_CONNECT_URL: 'http://192.168.1.20:3000' },
      interfaces: { eth0: [iface('10.0.0.5')] },
    });

    expect(result.source).toBe('override');
    expect(result.urls).toEqual([
      { url: 'http://192.168.1.20:3000', kind: 'override' },
    ]);
    expect(result.loopbackUrl).toBe('http://localhost:3000');
  });

  it('если все значения override невалидны — возвращается LAN-список', () => {
    const result = resolve({
      headers: { host: 'localhost:3000' },
      env: { DCS_CONNECT_URL: 'ftp://x, not-a-url' },
      interfaces: lan,
    });

    expect(result.source).toBe('lan');
    expect(result.urls[0].url).toBe('http://192.168.1.10:3000');
  });
});

describe('QR для /connect', () => {
  it('кодирует LAN-адрес, а не loopback', () => {
    const result = resolve({
      headers: { host: 'localhost:3000' },
      interfaces: lan,
    });
    const primary = result.urls[0].url;
    expect(primary).toBe('http://192.168.1.10:3000');

    const qr = qrSvgDataUrl(primary);
    expect(qr.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(qr).not.toBe(qrSvgDataUrl('http://localhost:3000'));
    expect(qr).toBe(qrSvgDataUrl('http://192.168.1.10:3000'));
    const svg = Buffer.from(qr.split(',')[1], 'base64').toString('utf8');
    expect(svg).toContain('<svg');
  });
});
