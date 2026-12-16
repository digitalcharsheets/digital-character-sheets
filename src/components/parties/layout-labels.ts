'use client';

import type { TranslationKey, TranslationVars } from '@/lib/i18n';
import type { SceneBackground, SceneGrid } from '@/lib/scene';

/**
 * Подписи общих параметров локации для диалогов и карточек. Одна точка, где
 * «5 ft» и «Dark stone» собираются из словаря: иначе сообщения о несовпадении
 * сетки/фона в разных диалогах звучали бы по-разному.
 */
export type LayoutTranslate = (
  key: TranslationKey,
  vars?: TranslationVars,
) => string;

/** Размер клетки с единицей: «5 ft» / «1 m». */
export function gridCellLabel(
  grid: Pick<SceneGrid, 'unit' | 'size'>,
  t: LayoutTranslate,
): string {
  return `${grid.size} ${t(grid.unit === 'm' ? 'scenes.unitM' : 'scenes.unitFt')}`;
}

/** Название фона сцены/локации из словаря. */
export function backgroundLabel(
  background: SceneBackground,
  t: LayoutTranslate,
): string {
  if (background === 'paper') return t('scenes.backgroundPaper');
  if (background === 'none') return t('scenes.backgroundNone');
  return t('scenes.backgroundStone');
}
