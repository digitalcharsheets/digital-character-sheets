import type { LanKind, NetworkInterfacesLike } from './types';

/**
 * ─── LANDMARK: LAN ADDRESSES ────────────────────────────────────────────────
 * Отбор адресов для страницы `/connect`: только IPv4 из частных диапазонов
 * RFC1918 и link-local (`169.254.0.0/16`). Loopback, публичные адреса, IPv6
 * и `internal`-интерфейсы не показываются: телефон по ним не подключится, а
 * публичный IP на странице — лишняя утечка.
 *
 * Node не помечает виртуальные интерфейсы (`docker0`, `vmnet`, `utun`),
 * поэтому фильтра по именам нет: в UI есть пометка «если адрес не тот —
 * проверьте настройки сети». Link-local обычно бесполезен для телефона,
 * поэтому он всегда идёт последним.
 */

export interface LanAddress {
  address: string;
  kind: LanKind;
}

/** Строгий разбор IPv4: 4 октета 0–255, без ведущих нулей и мусора. */
function parseIpv4(address: string): number[] | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

/**
 * Классифицировать IPv4-адрес: `private` (RFC1918), `link-local`
 * (`169.254/16`) или `null` (loopback, публичный, IPv6, мусор).
 */
function classifyLanIpv4(address: string): LanKind | null {
  const octets = parseIpv4(address.trim());
  if (!octets) return null;
  const [first, second] = octets;
  if (first === 10) return 'private';
  if (first === 172 && second >= 16 && second <= 31) return 'private';
  if (first === 192 && second === 168) return 'private';
  if (first === 169 && second === 254) return 'link-local';
  return null;
}

/**
 * Собрать LAN-адреса из `os.networkInterfaces()`: без `internal`, только
 * IPv4, без дублей, RFC1918 раньше link-local (внутри группы — порядок
 * интерфейсов, как их отдал Node).
 */
export function pickLanAddresses(
  interfaces: NetworkInterfacesLike,
): LanAddress[] {
  const privateAddresses: LanAddress[] = [];
  const linkLocalAddresses: LanAddress[] = [];
  const seen = new Set<string>();

  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      // Node 18+ — строка `'IPv4'`, старые версии — число `4`.
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      const address = entry.address.trim();
      if (!address || seen.has(address)) continue;
      const kind = classifyLanIpv4(address);
      if (!kind) continue;
      seen.add(address);
      if (kind === 'private') privateAddresses.push({ address, kind });
      else linkLocalAddresses.push({ address, kind });
    }
  }

  return [...privateAddresses, ...linkLocalAddresses];
}
