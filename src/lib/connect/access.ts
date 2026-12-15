/**
 * ─── LANDMARK: CONNECT ACCESS ───────────────────────────────────────────────
 * Когда показывать «локальный» доступ: карточку в `/admin` и (через неё)
 * страницу `/connect`. Признак один — явный LAN-режим (`DCS_LAN=1`) или
 * приватный пресет (`legal.privacy.enabled=false`). В публичном HTTPS оба
 * условия ложны: LAN-адреса бесполезны снаружи и раскрывали бы внутреннюю
 * сеть, поэтому карточка не рендерится и эталоны админки не меняются.
 *
 * Модуль чистый: его читает серверный layout, а клиент получает готовый
 * `PublicInstanceConfig.connect.enabled`.
 */

export function isConnectEnabled({
  env = process.env,
  privacyEnabled,
}: {
  env?: Record<string, string | undefined>;
  privacyEnabled: boolean;
}): boolean {
  // DCS_LAN — явный opt-in; никакого «угадывания» по IP или хосту запроса.
  return env.DCS_LAN === '1' || !privacyEnabled;
}
