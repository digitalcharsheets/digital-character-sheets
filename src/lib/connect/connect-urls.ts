import { networkInterfaces } from 'node:os';

import { pickLanAddresses } from './addresses';
import type {
  ConnectHeaders,
  ConnectUrl,
  ConnectUrlInput,
  ConnectUrls,
  NetworkInterfacesLike,
} from './types';

/**
 * ─── LANDMARK: CONNECT URLS ─────────────────────────────────────────────────
 * Серверный резолвер адресов для `/connect`. Страница обязана отдавать QR на
 * LAN-адрес, а не на `window.location.origin`: если мастер открыл её по
 * `localhost`, телефон получит бесполезный `http://localhost:…`. Поэтому
 * список берётся из `os.networkInterfaces()` на каждый запрос, а порт и схема —
 * из заголовков запроса (`Host`, `X-Forwarded-Host`, `X-Forwarded-Proto`) и
 * `PORT`.
 *
 * Приоритет порта: явный порт из `Host`/`X-Forwarded-Host` → `PORT` → порт по
 * умолчанию для схемы (80/443). Схема — из `X-Forwarded-Proto`, иначе `http`:
 * LAN-режим работает по HTTP, а за HTTPS-прокси прокси выставляет заголовок.
 *
 * `DCS_CONNECT_URL` — явный override для тестов/нестандартной сети: один или
 * несколько http(s)-адресов через запятую или пробел. Он важнее интерфейсов
 * (визуальные эталоны фиксируют адрес именно так), но не отключает фильтр
 * LAN-адресов: без override на страницу попадают только RFC1918 +
 * link-local. Невалидные элементы списка игнорируются; если валидных нет,
 * резолвер возвращает LAN-адреса как обычно.
 *
 * Публичные IP, loopback, IPv6 и секреты на страницу не попадают.
 */

const CONNECT_OVERRIDE_ENV = 'DCS_CONNECT_URL';
const DEFAULT_PORTS = { http: 80, https: 443 } as const;
type ConnectScheme = keyof typeof DEFAULT_PORTS;

function parseScheme(value: string | null | undefined): ConnectScheme | null {
  // Прокси может прислать цепочку `https, http`; берём первый (клиентский) hop.
  const first = value?.split(',')[0]?.trim().toLowerCase();
  return first === 'http' || first === 'https' ? first : null;
}

function parsePort(value: string | null | undefined): number | null {
  const raw = value?.trim();
  if (!raw || !/^\d{1,5}$/.test(raw)) return null;
  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : null;
}

/** Порт из `host:port` / `[v6]:port`; `null`, если порт не указан явно. */
function portFromHost(host: string | null | undefined): number | null {
  const value = host?.trim();
  if (!value) return null;
  if (value.startsWith('[')) {
    const close = value.indexOf(']');
    if (close === -1) return null;
    const rest = value.slice(close + 1);
    return rest.startsWith(':') ? parsePort(rest.slice(1)) : null;
  }
  const colon = value.lastIndexOf(':');
  // Больше одного двоеточия без скобок — это IPv6, а не `host:port`.
  if (colon <= 0 || colon !== value.indexOf(':')) return null;
  return parsePort(value.slice(colon + 1));
}

/** Origin без порта по умолчанию: `http://192.168.1.10:3000`, `https://host`. */
function buildOrigin(
  scheme: ConnectScheme,
  host: string,
  port: number,
): string {
  const url = new URL(`${scheme}://${host}`);
  if (port !== DEFAULT_PORTS[scheme]) url.port = String(port);
  return url.origin;
}

function normalizeOverride(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    // База без пути/query/hash — это origin; иначе сохраняем путь, который
    // оператор задал явно (например, ссылку на конкретный маршрут).
    if (url.pathname === '/' && !url.search && !url.hash) return url.origin;
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

/**
 * Разобрать `DCS_CONNECT_URL`: адреса через запятую/пробел. Возвращает только
 * валидные http(s)-URL без дублей; источники перечисляются в том же порядке,
 * что задал оператор (первый адрес — основной, на него ведёт QR).
 */
function parseConnectUrlOverride(raw: string | undefined): ConnectUrl[] {
  if (!raw?.trim()) return [];
  const urls: ConnectUrl[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(/[\s,]+/)) {
    if (!token) continue;
    const url = normalizeOverride(token);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push({ url, kind: 'override' });
  }
  return urls;
}

function effectivePort(
  headers: ConnectHeaders,
  env: Record<string, string | undefined>,
  scheme: ConnectScheme,
): number {
  // X-Forwarded-Host важнее Host: за прокси именно он — адрес, который видит
  // браузер (и порт, по которому телефон реально откроет страницу).
  const host = headers.forwardedHost?.trim() || headers.host?.trim() || '';
  return portFromHost(host) ?? parsePort(env.PORT) ?? DEFAULT_PORTS[scheme];
}

export function resolveConnectUrls({
  headers,
  env = process.env,
  interfaces,
}: ConnectUrlInput): ConnectUrls {
  const scheme = parseScheme(headers.forwardedProto) ?? 'http';
  const port = effectivePort(headers, env, scheme);
  const loopbackUrl = buildOrigin(scheme, 'localhost', port);

  const override = parseConnectUrlOverride(env[CONNECT_OVERRIDE_ENV]);
  if (override.length > 0) {
    return { urls: override, loopbackUrl, source: 'override' };
  }

  // `interfaces` инжектируется тестами; в рантайме читаем интерфейсы запроса.
  const source: NetworkInterfacesLike = interfaces ?? networkInterfaces();
  const urls: ConnectUrl[] = pickLanAddresses(source).map(
    ({ address, kind }) => ({
      url: buildOrigin(scheme, address, port),
      // Наружу `private` — это обычный LAN-адрес; `link-local` остаётся
      // отдельным видом, чтобы UI мог предупредить о его ограниченности.
      kind: kind === 'private' ? 'lan' : 'link-local',
    }),
  );

  return {
    urls,
    loopbackUrl,
    source: urls.length > 0 ? 'lan' : 'none',
  };
}
