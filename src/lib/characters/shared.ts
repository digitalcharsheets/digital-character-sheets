/**
 * ─── LANDMARK: PORTABLE SHAPES ──────────────────────────────────────────────
 * Клиентская часть системы персонажей: типы листа, сводок архива/корзины,
 * формат журнала и подписи. Без `node:*` и без DOM — можно импортировать в
 * браузерный бандл.
 */

import type { CardBadgeVariant } from '@/games/types';

export interface CharacterSummary {
  id: string;
  name: string;
  systemId: string | null;
  updatedAt: string | null;
}

/**
 * Локализованная подпись карточки из слота плагина `CardSummary`. Список
 * архива/корзины отдаёт её готовой, чтобы карточка выглядела как на главной:
 * ядро не знает полей листа конкретной игры.
 */
export interface CharacterCardSummary {
  text: string;
  badgeVariant?: CardBadgeVariant;
}

export interface WriteToken {
  page: string;
  seq: number;
}

export interface ArchivedCharacterSummary extends CharacterSummary {
  archivedAt: string;
  cardSummary?: CharacterCardSummary | null;
}

export interface TrashedCharacterSummary extends CharacterSummary {
  deletedAt: string;
  expiresAt: string;
  cardSummary?: CharacterCardSummary | null;
}

export * from '@/lib/history-types';
export * from '@/lib/history-labels';
export * from '@/lib/character-conflict';
export * from '@/lib/character-portable';
export * from '@/lib/character-version';
export * from '@/lib/character-delete-error';
export * from '@/lib/character-freshness';
export * from '@/lib/character-revision';
export * from '@/lib/character-save-events';
