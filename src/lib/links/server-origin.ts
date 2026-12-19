// src/lib/links/server-origin.ts
import { resolveConnectUrls } from '@/lib/connect/connect-urls';
import type { ConnectHeaders, ConnectUrlInput } from '@/lib/connect/types';

import { normalizeLinkOrigin } from './origin';

/**
 * ─── LANDMARK: LINK ORIGIN (SERVER) ────────────────────────────────────────
 * Серверный origin для ссылок приглашений/экрана/шаринга. Считается в
 * root-layout на каждый запрос и уходит клиенту в
 * `PublicInstanceConfig.links.origin`; компоненты не читают `window.location`
 * для сборки ссылки.
 *
 * Приоритет:
 *   1. LAN/private (`DCS_LAN=1` или приватный пресет):
 *      - `DCS_CONNECT_URL` (явный адрес для телефонов), если задан;
 *      - адрес из запроса (`X-Forwarded-Host`/`Host`), если он не loopback;
 *      - иначе LAN-адрес из `os.networkInterfaces()` (тот же резолвер, что у
 *        `/connect`): мастер, открывший админку по `localhost`, всё равно
 *        получит ссылку на LAN-адрес;
 *      - если интерфейсов нет — loopback из запроса (честный fallback).
 *   2. Публичный HTTPS: канонический `instance.publicUrl`/`DCS_PUBLIC_URL`,
 *      если задан, иначе origin из заголовков запроса. LAN-адреса в публичном
 *      режиме не подставляются.
 *
 * Никаких «угадываний» по IP клиента: loopback определяется по Host запроса,
 * а LAN-адреса берутся из интерфейсов сервера.
 */

export type LinkHeaderValue = string | null | undefined;

export interface LinkRequestHeaders {
  host?: LinkHeaderValue;
  forwardedHost?: LinkHeaderValue;
  forwardedProto?: LinkHeaderValue;
}

export interface ResolveServerLinkOriginInput {
  headers: LinkRequestHeaders;
  env?: Record<string, string | undefined>;
  /** Инжектируется тестами; в рантайме `os.networkInterfaces()`. */
  interfaces?: ConnectUrlInput['interfaces'];
  /** `instance.publicUrl` или `DCS_PUBLIC_URL`; может быть пустым. */
  publicUrl?: string | null;
  /** `isConnectEnabled`: LAN-режим или приватный пресет. */
  connectEnabled: boolean;
}

function parseScheme(value: LinkHeaderValue): 'http' | 'https' {
  const first = value?.split(',')[0]?.trim().toLowerCase();
  return first === 'https' ? 'https' : 'http';
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.localhost')
  );
}

/** Origin из заголовков запроса (`Host`/`X-Forwarded-Host` + протокол). */
export function requestLinkOrigin(
  headers: LinkRequestHeaders,
): { origin: string; loopback: boolean } | null {
  const host = (headers.forwardedHost || headers.host || '').trim();
  if (!host) return null;
  const scheme = parseScheme(headers.forwardedProto);
  try {
    const url = new URL(`${scheme}://${host}`);
    return { origin: url.origin, loopback: isLoopbackHostname(url.hostname) };
  } catch {
    return null;
  }
}

export function resolveServerLinkOrigin({
  headers,
  env = process.env,
  interfaces,
  publicUrl,
  connectEnabled,
}: ResolveServerLinkOriginInput): string {
  const request = requestLinkOrigin(headers);

  if (connectEnabled) {
    const connectHeaders: ConnectHeaders = {
      host: headers.host,
      forwardedHost: headers.forwardedHost,
      forwardedProto: headers.forwardedProto,
    };
    const connect = resolveConnectUrls({
      headers: connectHeaders,
      env,
      interfaces,
    });
    if (connect.source === 'override' && connect.urls[0]) {
      return normalizeLinkOrigin(connect.urls[0].url) || request?.origin || '';
    }
    if (request && !request.loopback) return request.origin;
    if (connect.urls[0]) {
      const lan = normalizeLinkOrigin(connect.urls[0].url);
      if (lan) return lan;
    }
    return request?.origin || '';
  }

  const canonical = normalizeLinkOrigin(publicUrl);
  if (canonical) return canonical;
  return request?.origin || '';
}
