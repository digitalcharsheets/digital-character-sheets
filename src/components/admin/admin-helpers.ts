import { getGameDefinition } from '@/games/games';
import { getGameModule } from '@/games/registry';
import type { AdminActionReason } from '@/lib/admin-types';
import type { Language } from '@/lib/language';

type Translate = (key: string) => string;

/**
 * Локализованное сообщение по машиночитаемой причине отказа админского API.
 * `null` — причина неизвестна, показываем текст с сервера.
 */
export function adminReasonMessage(
  reason: AdminActionReason | undefined,
  t: Translate,
): string | null {
  switch (reason) {
    case 'username_taken':
      return t('admin.usernameTaken');
    case 'last_admin':
      return t('admin.lastAdmin');
    case 'self':
      return t('admin.selfAction');
    case 'not_found':
      return t('admin.userNotFound');
    default:
      return null;
  }
}

/** Дата в коротком формате текущей локали; null/мусор — прочерк. */
export function formatAdminDate(
  iso: string | null,
  language: Language,
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}

/**
 * Ярлык игры в «Списке чарлистов»: короткий код редакции (`dh2e`) и полное
 * имя игры с редакцией для tooltip. `nameKey` модуля — только редакция
 * («2nd Edition»), поэтому игра добавляется по `gameId`. Неизвестный или
 * неустановленный плагин показываем сырым `systemId`/`gameSystem`, без
 * выдуманного имени.
 */
export function adminGameBadge(
  character: { systemId: string | null; gameSystem: string },
  t: Translate,
): { code: string; title: string | null } {
  const gameModule = character.systemId
    ? getGameModule(character.systemId)
    : undefined;
  if (!gameModule) {
    return { code: character.systemId ?? character.gameSystem, title: null };
  }

  const gameDefinition = getGameDefinition(gameModule.gameId);
  const title = [
    gameDefinition ? t(gameDefinition.nameKey) : null,
    t(gameModule.nameKey),
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  return { code: gameModule.shortCode, title };
}

/** Дата и время в коротком формате текущей локали; null/мусор — прочерк. */
export function formatAdminDateTime(
  iso: string | null,
  language: Language,
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}

/** Байты в человекочитаемую строку без зависимости от i18n. */
export function formatAdminBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Сколько целых дней осталось до срока; просроченное — 0. */
export function adminDaysLeft(
  expiresAt: string | null,
  now = Date.now(),
): number {
  if (!expiresAt) return 0;
  const time = Date.parse(expiresAt);
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, Math.ceil((time - now) / (24 * 60 * 60 * 1000)));
}
