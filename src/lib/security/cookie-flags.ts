/**
 * ─── LANDMARK: COOKIE FLAGS ────────────────────────────────────────────────
 * Одна точка правды для атрибута `Secure` и префикса `__Host-` у всех
 * подписанных cookie инстанса (сессия, 2fa, sudo) и у cookie языка.
 *
 * Публичный режим (production за HTTPS-прокси) остаётся прежним: `Secure` и
 * `__Host-`. `DCS_LAN=1` — явный opt-in для HTTP в доверенной локальной сети:
 * браузер не отправит `Secure`-cookie по HTTP, а `__Host-` без `Secure`
 * невалиден, поэтому LAN снимает оба признака. `DCS_COOKIE_INSECURE=1`
 * остаётся ручным флагом отладки; `DCS_COOKIE_SECURE=1` — совместимым
 * способом включить `Secure` в dev. Конфликт `DCS_LAN=1` и
 * `DCS_COOKIE_SECURE=1` ловит `src/lib/env.ts` на старте.
 *
 * Модуль не тянет Node API: его импортирует `language.ts`, общий для сервера
 * и клиента.
 */

const HOST_COOKIE_PREFIX = '__Host-';

export type CookieFlagEnv = Record<string, string | undefined>;

/**
 * Нужен ли `Secure`. `DCS_LAN` проверяется первым: LAN — явный режим, и
 * случайно выставленный `DCS_COOKIE_SECURE=1` не должен сделать cookie
 * неотправляемой по HTTP (валидация всё равно остановит такой старт).
 */
export function cookieSecureFlag(source: CookieFlagEnv = process.env): boolean {
  if (source.DCS_LAN === '1') return false;
  if (source.DCS_COOKIE_INSECURE === '1') return false;
  if (source.DCS_COOKIE_SECURE === '1') return true;
  return source.NODE_ENV === 'production';
}

/**
 * Имя cookie для текущего режима. `base` — имя без префикса, например
 * `dcs_session`; в публичном режиме получается `__Host-dcs_session`.
 */
export function sessionCookieName(
  base: string,
  source: CookieFlagEnv = process.env,
): string {
  return cookieSecureFlag(source) ? `${HOST_COOKIE_PREFIX}${base}` : base;
}

/**
 * Собрать `Set-Cookie` в одном формате для всех подписанных cookie инстанса:
 * `HttpOnly; SameSite=Lax; Path=/`, `Secure` в публичном production.
 */
export function buildCookieHeader(
  name: string,
  value: string,
  maxAgeSeconds: number,
  source: CookieFlagEnv = process.env,
): string {
  const parts = [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (cookieSecureFlag(source)) parts.push('Secure');
  return parts.join('; ');
}
