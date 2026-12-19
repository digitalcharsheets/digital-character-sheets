/**
 * ─── LANDMARK: CONNECT ACCESS ───────────────────────────────────────────────
 * Когда показывать «локальный» доступ: карточку в `/admin` и саму страницу
 * `/connect`. Признак один — явный LAN-режим (`DCS_LAN=1`) или приватный
 * пресет (`legal.privacy.enabled=false`). В публичном HTTPS оба условия ложны:
 * LAN-адреса бесполезны снаружи и раскрывали бы внутреннюю сеть, поэтому
 * карточка не рендерится, а `/connect` отвечает 404.
 *
 * Модуль чистый: его читают серверный layout (карточка и
 * `PublicInstanceConfig.connect.enabled`), страница `/connect` (гейт 404) и
 * тесты.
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
