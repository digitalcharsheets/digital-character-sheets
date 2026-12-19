import { describe, expect, it } from 'vitest';

import type { NetworkInterfacesLike } from '@/lib/connect/types';
import {
  buildDisplayLink,
  buildInviteLink,
  buildShareLink,
  normalizeLinkOrigin,
  resolveLinkOrigin,
} from '@/lib/links/origin';
import {
  requestLinkOrigin,
  resolveServerLinkOrigin,
} from '@/lib/links/server-origin';

/**
 * ─── LANDMARK: LINK ORIGIN TESTS ────────────────────────────────────────────
 * Origin ссылок приглашений/экрана/шаринга: серверный резолвер (LAN-fallback,
 * `DCS_CONNECT_URL`, `DCS_PUBLIC_URL`, заголовки) и клиентские билдеры
 * `/join/<code>`, `/display/<token>`, `/share/<token>`.
 *
 * Ключевой сценарий: мастер открыл админку по `localhost`, а ссылка обязана
 * вести на LAN-адрес; в публичном HTTPS LAN-адреса не подставляются.
 */

const LAN: NetworkInterfacesLike = {
  eth0: [{ address: '192.168.1.10', family: 'IPv4', internal: false }],
  docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
};

describe('resolveServerLinkOrigin: LAN/private', () => {
  it('loopback + интерфейсы → LAN-origin с портом из Host', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: {},
        interfaces: LAN,
        connectEnabled: true,
      }),
    ).toBe('http://192.168.1.10:3000');
  });

  it('DCS_CONNECT_URL важнее интерфейсов и loopback', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: { DCS_CONNECT_URL: 'http://192.168.1.20:3000/connect' },
        interfaces: LAN,
        connectEnabled: true,
      }),
    ).toBe('http://192.168.1.20:3000');
  });

  it('адрес из запроса не-loopback сохраняется как есть', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: '192.168.1.10:3000' },
        env: {},
        interfaces: LAN,
        connectEnabled: true,
      }),
    ).toBe('http://192.168.1.10:3000');
  });

  it('без LAN-интерфейсов и override — честный loopback из запроса', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: {},
        interfaces: {},
        connectEnabled: true,
      }),
    ).toBe('http://localhost:3000');
  });

  it('DCS_PUBLIC_URL не перебивает LAN-origin в LAN-режиме', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: {},
        interfaces: LAN,
        publicUrl: 'https://dcsheets.space',
        connectEnabled: true,
      }),
    ).toBe('http://192.168.1.10:3000');
  });
});

describe('resolveServerLinkOrigin: публичный HTTPS', () => {
  it('за прокси берёт X-Forwarded-Host/Proto', () => {
    expect(
      resolveServerLinkOrigin({
        headers: {
          host: '127.0.0.1:3000',
          forwardedHost: 'dcsheets.space',
          forwardedProto: 'https',
        },
        env: {},
        interfaces: LAN,
        connectEnabled: false,
      }),
    ).toBe('https://dcsheets.space');
  });

  it('канонический publicUrl важнее заголовков', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: {},
        interfaces: LAN,
        publicUrl: 'https://canon.example/base',
        connectEnabled: false,
      }),
    ).toBe('https://canon.example');
  });

  it('не подставляет LAN-адреса в публичном режиме', () => {
    expect(
      resolveServerLinkOrigin({
        headers: { host: 'localhost:3000' },
        env: {},
        interfaces: LAN,
        connectEnabled: false,
      }),
    ).toBe('http://localhost:3000');
  });

  it('без Host и publicUrl возвращает пустую строку', () => {
    expect(
      resolveServerLinkOrigin({
        headers: {},
        env: {},
        interfaces: LAN,
        connectEnabled: false,
      }),
    ).toBe('');
  });
});

describe('requestLinkOrigin', () => {
  it('различает loopback и публичный хост', () => {
    expect(requestLinkOrigin({ host: 'localhost:3000' })).toEqual({
      origin: 'http://localhost:3000',
      loopback: true,
    });
    expect(requestLinkOrigin({ host: '127.0.0.1:3000' })?.loopback).toBe(true);
    expect(
      requestLinkOrigin({
        host: '127.0.0.1:3000',
        forwardedHost: 'dcsheets.space',
        forwardedProto: 'https',
      }),
    ).toEqual({ origin: 'https://dcsheets.space', loopback: false });
  });

  it('мусорный Host не роняет резолвер', () => {
    expect(requestLinkOrigin({ host: '[]' })).toBeNull();
    expect(requestLinkOrigin({})).toBeNull();
  });
});

describe('клиентские ссылки', () => {
  it('normalizeLinkOrigin оставляет только http(s)-origin', () => {
    expect(normalizeLinkOrigin('http://192.168.1.20:3000/join/abc')).toBe(
      'http://192.168.1.20:3000',
    );
    expect(normalizeLinkOrigin('javascript:alert(1)')).toBe('');
    expect(normalizeLinkOrigin('not a url')).toBe('');
    expect(normalizeLinkOrigin(undefined)).toBe('');
  });

  it('resolveLinkOrigin: серверный origin важнее window', () => {
    expect(
      resolveLinkOrigin('http://192.168.1.20:3000', 'http://localhost:3000'),
    ).toBe('http://192.168.1.20:3000');
    expect(resolveLinkOrigin('', 'http://localhost:3000')).toBe(
      'http://localhost:3000',
    );
  });

  it('ссылка приглашения ведёт на /join/<code> с LAN-origin', () => {
    expect(buildInviteLink('http://192.168.1.20:3000', 'ab-cd 1234')).toBe(
      'http://192.168.1.20:3000/join/ABCD1234',
    );
    expect(buildInviteLink('http://192.168.1.20:3000', '')).toBe('');
  });

  it('ссылка экрана ведёт на /display/<token> с LAN-origin', () => {
    expect(buildDisplayLink('http://192.168.1.20:3000', '/display/tok-1')).toBe(
      'http://192.168.1.20:3000/display/tok-1',
    );
    expect(
      buildDisplayLink('http://192.168.1.20:3000', '/display/tok-1'),
    ).not.toContain('localhost');
    expect(buildDisplayLink('http://192.168.1.20:3000', '')).toBe('');
  });

  it('ссылка шаринга ведёт на /share/<token> с LAN-origin', () => {
    expect(buildShareLink('http://192.168.1.20:3000', '/share/tok-2')).toBe(
      'http://192.168.1.20:3000/share/tok-2',
    );
    expect(
      buildShareLink('http://192.168.1.20:3000', '/share/tok-2'),
    ).not.toContain('localhost');
  });
});
