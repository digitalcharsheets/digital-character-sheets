/**
 * ─── LANDMARK: ARCHIVE MODEL ────────────────────────────────────────────────
 * Общие типы и разбор адреса вкладки для `/archive`: их читают и загрузка
 * данных, и карточки, поэтому описание не дублируется в каждом компоненте.
 *
 * Активную вкладку задаёт `?tab=archive|trash|tables` — единственный источник
 * deep link. Неизвестное значение трактуем как «Персонажи»: старая или битая
 * ссылка не должна открывать пустую страницу.
 */
import type { CardBadgeVariant } from '@/games/types';

export interface ArchiveEntry {
  id: string;
  name: string;
  systemId: string | null;
  updatedAt: string | null;
  archivedAt?: string;
  deletedAt?: string;
  expiresAt?: string;
  /** Локализованная подпись карточки из слота плагина `CardSummary`. */
  cardSummary?: {
    text: string;
    badgeVariant?: CardBadgeVariant;
  } | null;
}

export interface ArchiveResponse {
  success: boolean;
  archive: ArchiveEntry[];
  trash: ArchiveEntry[];
  retentionDays: number;
}

export type CharacterTab = 'archive' | 'trash';
export type Tab = CharacterTab | 'tables';

export function parseTab(value: string | null): Tab {
  if (value === 'trash' || value === 'tables') return value;
  return 'archive';
}

export function tabUrl(tab: Tab): string {
  return tab === 'archive' ? '/archive' : `/archive?tab=${tab}`;
}
