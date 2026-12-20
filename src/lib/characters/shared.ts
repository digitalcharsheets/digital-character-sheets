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
  /**
   * Локализованная подпись карточки из слота плагина `CardSummary`. Есть в
   * `?view=summary` (дашборд), архиве и корзине — карточка рисует её без
   * загрузки полного листа. `null` — слота/плагина нет или подпись не
   * сложилась.
   */
  cardSummary?: CharacterCardSummary | null;
}

/**
 * Режим списка листов в `CharacterProvider`: `summary` — карточки дашборда
 * (лёгкие записи с готовой подписью), `full` — полные листы для страниц
 * листа и массового редактора.
 */
export type CharacterListMode = 'summary' | 'full';

/**
 * Локализованная подпись карточки из слота плагина `CardSummary`. Список
 * архива/корзины и `?view=summary` отдают её готовой, чтобы карточка
 * выглядела как на главной: ядро не знает полей листа конкретной игры.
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
}

export interface TrashedCharacterSummary extends CharacterSummary {
  deletedAt: string;
  expiresAt: string;
}

export * from '@/lib/history-types';
export * from '@/lib/history-labels';
export * from '@/lib/character-conflict';
export * from '@/lib/character-version';
export * from '@/lib/character-portable';
export * from '@/lib/character-delete-error';
export * from '@/lib/character-freshness';
export * from '@/lib/character-revision';
export * from '@/lib/character-save-events';
