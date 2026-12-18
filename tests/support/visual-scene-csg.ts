import type {
  SceneGrid,
  ScenePatch,
  ScenePathPrimitive,
  ScenePrimitive,
  SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CSG VISUAL FIXTURE ─────────────────────────────────────────
 * Сцена «Boolean showcase» (24×16) для визуальных эталонов D74b: точный
 * Merge/Subtract в редакторе (desktop/tablet) и результат на телефоне.
 *
 * Операнды (снизу вверх):
 * - прямоугольник-база `floor` 2…12 × 3…13;
 * - эллипс `water` 10…18 × 3…13, перекрывающий правый край базы;
 * - круг `hazard` 5…9 × 6…10 внутри базы (дырка при вычитании).
 *
 * `Subtract` из базы (нижней выбранной) даёт один `path` с дуговым вырезом
 * справа и круглой дырой: внешний контур `L+A`, дырка из двух `A`; `Merge`
 * даёт один `path` `L+A` без внутреннего круга (он поглощён базой).
 * Геометрия результата — точный вывод движка (фикстура для мобильного
 * просмотра, где редактор read-only и применить операцию нельзя).
 */

export const CSG_SCENE_NAME = 'Boolean showcase';
export const CSG_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

export const CSG_IDS = {
  rect: 'sp_CSG0000001',
  ellipse: 'sp_CSG0000002',
  circle: 'sp_CSG0000003',
  title: 'sp_CSG0000004',
  hint: 'sp_CSG0000005',
  result: 'sp_CSG0000010',
} as const;

const rect: SceneShapePrimitive = {
  id: CSG_IDS.rect,
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 2,
  y: 3,
  w: 10,
  h: 10,
};

const ellipse: SceneShapePrimitive = {
  id: CSG_IDS.ellipse,
  kind: 'ellipse',
  role: 'water',
  opacity: 1,
  cx: 14,
  cy: 8,
  rx: 4,
  ry: 5,
};

const circle: SceneShapePrimitive = {
  id: CSG_IDS.circle,
  kind: 'ellipse',
  role: 'hazard',
  opacity: 1,
  cx: 7,
  cy: 8,
  rx: 2,
  ry: 2,
};

function label(id: string, x: number, y: number, text: string, size: number) {
  return { id, kind: 'label' as const, x, y, text, opacity: 0.9, size };
}

const title = label(CSG_IDS.title, 12, 1.5, 'BOOLEAN · EXACT CSG', 1.2);

const operandsHint = label(
  CSG_IDS.hint,
  12,
  14.5,
  'Subtract: rectangle − ellipse − circle',
  0.9,
);

const resultHint = label(
  CSG_IDS.hint,
  12,
  14.5,
  'Result: arc cut + round hole',
  0.9,
);

/**
 * Результат `rectangle − ellipse − circle` (роль верхнего операнда —
 * `hazard`): внешний контур базы с дуговым вырезом (эллипс 10…18 × 3…13,
 * вырезана левая часть) и круглая дыра радиуса 2 в (7,8). Контрольные
 * значения — вывод `booleanOperation`, не ручная подгонка.
 */
const result: ScenePathPrimitive = {
  id: CSG_IDS.result,
  kind: 'path',
  role: 'hazard',
  opacity: 1,
  fillRule: 'evenodd',
  contours: [
    {
      closed: true,
      start: { x: 2, y: 3 },
      segments: [
        { type: 'L', x: 2, y: 13 },
        { type: 'L', x: 12, y: 13 },
        { type: 'L', x: 12, y: 12.330127018922193 },
        {
          type: 'A',
          rx: 4,
          ry: 5,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 12,
          y: 3.6698729810778072,
        },
        { type: 'L', x: 12, y: 3 },
        { type: 'L', x: 2, y: 3 },
      ],
    },
    {
      closed: true,
      start: { x: 5, y: 8 },
      segments: [
        {
          type: 'A',
          rx: 2,
          ry: 2,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 9,
          y: 8,
        },
        {
          type: 'A',
          rx: 2,
          ry: 2,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 5,
          y: 8,
        },
      ],
    },
  ],
};

/** Сцена с тремя операндами: выбор → превью Merge/Subtract → применение. */
export const CSG_PATCH: ScenePatch = {
  name: CSG_SCENE_NAME,
  grid: CSG_GRID,
  background: 'stone-dark',
  primitives: [rect, ellipse, circle, title, operandsHint],
  visibleToPlayers: true,
};

/** Та же сцена с точным результатом вычитания — для мобильного просмотра. */
export const CSG_RESULT_PATCH: ScenePatch = {
  name: CSG_SCENE_NAME,
  grid: CSG_GRID,
  background: 'stone-dark',
  primitives: [result, title, resultHint] satisfies ScenePrimitive[],
  visibleToPlayers: true,
};
