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

/** Вторая мета-строка карточки: размер холста, шаг клетки и фон. */
export function cardGeometryLabel(
  input: {
    cols: number;
    rows: number;
    grid: Pick<SceneGrid, 'unit' | 'size'>;
    background: SceneBackground;
  },
  t: LayoutTranslate,
): string {
  return [
    t('scenes.cardGridSize', { cols: input.cols, rows: input.rows }),
    gridCellLabel(input.grid, t),
    backgroundLabel(input.background, t),
  ].join(' · ');
}
