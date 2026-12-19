import type { PortableScene, PortableSceneToken } from '@/lib/portable-table';

import { v8MatrixScenePrimitives } from './import-scenes-helpers';
import { GROUPED_TOKENS, matrixSceneWith } from './portable-v58-fixtures';

/**
 * Общие фикстуры portable 5.9 (сцена v11): примитивы с `width` у новых фигур
 * (rect/ellipse/polygon/замкнутой arc), сцена с `matrix`/`texture`/группами,
 * готовый набор токенов и список «старых» версий, где `width` новых фигур
 * ещё не существовал. Вынесено в support, чтобы тесты формата и импорта не
 * дублировали литералы (`dedupe:check`, лимит 400 строк).
 */

/** Группа токенов v10 (та же, что в 5.8): один `groupId` у двух токенов. */
export const V59_TOKEN_GROUP = GROUPED_TOKENS[0].groupId as string;
export const V59_GROUPED_TOKENS = GROUPED_TOKENS as PortableSceneToken[];

/** Версии до 5.9: `width` у rect/ellipse/polygon/замкнутой arc запрещён. */
export const PRE_WIDTH_VERSIONS = ['5.0', '5.3', '5.5', '5.6', '5.7', '5.8'];

/**
 * Примитивы 5.9: v8-набор с `matrix`/`groupId` плюс `width` у rect,
 * ellipse, polygon и отдельная замкнутая `arc`. Открытая `arc` и `path` уже
 * несли `width` в v10 — они тоже остаются.
 */
export function widthScenePrimitives() {
  const base = v8MatrixScenePrimitives().map((primitive) => {
    if (primitive.kind === 'rect') return { ...primitive, width: 0.5 };
    if (primitive.kind === 'ellipse') return { ...primitive, width: 0.75 };
    if (primitive.kind === 'polygon') return { ...primitive, width: 1 };
    return primitive;
  });
  return [
    ...base,
    {
      id: 'sp_0000000008',
      kind: 'arc' as const,
      role: 'wall' as const,
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 2,
      start: 180,
      end: 360,
      closed: true,
      width: 1.5,
    },
  ];
}

/** Ширины примитивов `widthScenePrimitives()` в порядке массива. */
export const WIDTH_VALUES = [0.3, 0.4, 0.5, 0.75, 1, undefined, undefined, 1.5];

/** Сцена 5.9 с `width`, `matrix`, `texture` и группой токенов. */
export function widthSceneWith(
  name: string,
  texture: 'soft' | 'strong' = 'soft',
): PortableScene {
  return matrixSceneWith(name, texture, {
    primitives: widthScenePrimitives(),
    tokens: V59_GROUPED_TOKENS,
  });
}
