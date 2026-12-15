/**
 * ─── LANDMARK: CONNECT TYPES ────────────────────────────────────────────────
 * Общие типы страницы подключения `/connect`. Модуль чистый (без Node и
 * React): его импортирует и серверный резолвер адресов, и клиентский
 * `ConnectView` (только `import type`), поэтому серверный код с `node:os`
 * в браузерный бандл не попадает.
 */

/** Вид LAN-адреса: RFC1918 или link-local (`169.254.0.0/16`). */
export type LanKind = 'private' | 'link-local';

/** Откуда взялся адрес для подключения. */
export type ConnectUrlKind = 'lan' | 'link-local' | 'override';

/** Готовый адрес для телефона: URL и его происхождение. */
export interface ConnectUrl {
  url: string;
  kind: ConnectUrlKind;
}

/**
 * Минимальная форма `os.networkInterfaces()`: тестам не нужен настоящий
 * интерфейс, а `addresses.ts` остаётся свободным от `node:*`.
 */
export interface NetworkInterfaceLike {
  address: string;
  /** Node 18+ отдаёт `'IPv4'`, старые версии — `4`. */
  family: string | number;
  internal: boolean;
}

export type NetworkInterfacesLike = Record<
  string,
  readonly NetworkInterfaceLike[] | undefined
>;

/** Заголовки запроса, из которых берутся схема и порт LAN-адресов. */
export interface ConnectHeaders {
  /** `Host` — в LAN это обычно `<ip>:<port>`. */
  host?: string | null;
  /** `X-Forwarded-Host` — если перед Next стоит доверенный прокси. */
  forwardedHost?: string | null;
  /** `X-Forwarded-Proto` — `http` или `https`; без него считаем `http`. */
  forwardedProto?: string | null;
}

/** Вход резолвера: заголовки, окружение и (для тестов) интерфейсы. */
export interface ConnectUrlInput {
  headers: ConnectHeaders;
  env?: Record<string, string | undefined>;
  interfaces?: NetworkInterfacesLike;
}

/** Результат резолвера: адреса, loopback-подсказка и источник. */
export interface ConnectUrls {
  urls: ConnectUrl[];
  /** `http://localhost:<port>` — только для подсказки, QR на него не ведёт. */
  loopbackUrl: string;
  source: 'override' | 'lan' | 'none';
}
