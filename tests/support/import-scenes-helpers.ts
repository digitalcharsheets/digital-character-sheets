import { expect } from 'vitest';

import type { PortableScene } from '@/lib/portable-table';
import {
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeLayoutTable } from './portable-layout-fixtures';
import { makeTestScene } from './scene-fixtures';

/**
 * Общие фикстуры контрактных тестов сцен v7 (portable 5.5, импорт 5.4 и
 * 5.0–5.3, snap-нормализация): один и тот же arc, path-контур L/C/A, старый
 * v6-path, локационная таблица на две сцены и строгая проверка сцены. Тесты
 * `transfer-portable-v55`, `import-scenes-v6` и `import-geometry-path` берут
 * геометрию отсюда, чтобы не копировать её в каждом файле.
 */

export const SCENE_GROUP_ID = 'grp_0000000001';
export const SCENE_GROUP_ID_B = 'grp_0000000002';

/** id старого v6-path по умолчанию (`sp_…`, 10 символов Crockford). */
export const V6_PATH_ID = 'sp_0000000004';

/**
 * Старые v6-якоря вне шага 0.5 и их ожидаемый снап: путь в файле 5.4/5.0–5.3
 * нормализуется импортом, а v7-геометрия — нет.
 */
export const V6_PATH_POINTS = [
  { x: 0.2, y: 0.3 },
  { x: 3.3, y: 2.8 },
  { x: 5.7, y: 1.2 },
] as const;

export const V6_PATH_SNAPPED_POINTS = [
  { x: 0, y: 0.5 },
  { x: 3.5, y: 3 },
  { x: 5.5, y: 1 },
];

/** Старый v6-path (`points`/`closed`) из файла 5.4 до апгрейда в v7. */
export function v6PathPrimitive(
  overrides: Record<string, unknown> = {},
): ScenePrimitive {
  return {
    id: V6_PATH_ID,
    kind: 'path',
    role: 'wall',
    opacity: 0.8,
    points: V6_PATH_POINTS.map((point) => ({ ...point })),
    closed: false,
    ...overrides,
  } as unknown as ScenePrimitive;
}

/** v7 `arc` с точной off-grid геометрией; полный эллипс влезает в сетку 24×16. */
export function v7ArcPrimitive(
  overrides: Record<string, unknown> = {},
): ScenePrimitive {
  return {
    id: 'sp_0000000001',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8.25,
    cy: 8.5,
    rx: 3.25,
    ry: 2.5,
    start: 10.5,
    end: 190.25,
    closed: false,
    width: 0.3,
    groupId: SCENE_GROUP_ID,
    dash: true,
    dashSpacing: 2,
    label: 'Дуга',
    ...overrides,
  } as unknown as ScenePrimitive;
}

/**
 * Закрытый v7-path: `L` + `A` (оси повёрнуты на 15°) + `C`; старт и концы
 * off-grid, полный эллипс `A` — в сетке 24×16.
 */
export function v7PathPrimitive(
  overrides: Record<string, unknown> = {},
): ScenePathPrimitive {
  return {
    id: 'sp_0000000002',
    kind: 'path',
    role: 'floor',
    opacity: 0.9,
    fillRule: 'evenodd',
    width: 0.4,
    groupId: SCENE_GROUP_ID,
    label: 'Зал',
    contours: [
      {
        closed: true,
        start: { x: 4.25, y: 4.5 },
        segments: [
          { type: 'L', x: 10.25, y: 4.5 },
          {
            type: 'A',
            rx: 3,
            ry: 3,
            rotation: 15,
            largeArc: false,
            sweep: true,
            x: 10.25,
            y: 7.5,
          },
          {
            type: 'C',
            c1x: 8.5,
            c1y: 9.5,
            c2x: 6,
            c2y: 9.5,
            x: 4.25,
            y: 7.5,
          },
          { type: 'L', x: 4.25, y: 4.5 },
        ],
      },
    ],
    ...overrides,
  } as unknown as ScenePathPrimitive;
}

export interface V7CurvePrimitivesOptions {
  /** Группа arc/rect/label; по умолчанию `SCENE_GROUP_ID`. */
  groupId?: string;
  /** Группа path; по умолчанию совпадает с `groupId`. */
  pathGroupId?: string;
}

/**
 * Набор v7-примитивов для round-trip portable 5.5: `arc` + `path` L/C/A +
 * `rect` + `label` (группы и подпись сохраняются трансфером без потерь).
 */
export function v7CurveScenePrimitives(
  options: V7CurvePrimitivesOptions = {},
): ScenePrimitive[] {
  const groupId = options.groupId ?? SCENE_GROUP_ID;
  const pathGroupId = options.pathGroupId ?? groupId;
  return [
    v7ArcPrimitive({ groupId }),
    v7PathPrimitive({ groupId: pathGroupId }),
    {
      id: 'sp_0000000003',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 12,
      y: 2,
      w: 3,
      h: 2,
      groupId,
    },
    {
      id: 'sp_0000000004',
      kind: 'label',
      x: 2,
      y: 3,
      text: 'Вход',
      opacity: 1,
      groupId,
    },
  ];
}

/**
 * Каркас переносимого стола с главой, локацией 48×32 и двумя сценами в ней
 * (позиции 0,0 и 24,0): общий для 5.5-порталов и 5.4-апгрейда, где импорт
 * проверяет размещение и порталы между сценами одной локации.
 */
export function makeTwoSceneLocationTable(options: {
  systemId: string;
  scenes: PortableScene[];
}): Record<string, unknown> {
  return makeLayoutTable({
    systemId: options.systemId,
    chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
    locations: [
      {
        ref: 'location1',
        chapterRef: 'chapter1',
        name: 'Замок',
        order: 0,
        cols: 48,
        rows: 32,
        grid: { unit: 'ft', size: 5 },
        background: 'stone-dark',
        scenes: [
          { sceneIndex: 0, x: 0, y: 0 },
          { sceneIndex: 1, x: 24, y: 0 },
        ],
      },
    ],
    scenes: options.scenes,
    activeSceneIndex: 0,
  });
}

/**
 * Сцена из примитивов/токенов проходит строгий v7-разбор без потерь (число
 * примитивов/токенов и версия схемы). Для snap-тестов импорта: старые формы
 * сначала нормализуются/апгрейдятся, потом проверяются здесь.
 */
export function expectSceneStrictlyValid(
  primitives: ScenePrimitive[],
  tokens: SceneToken[] = [],
): void {
  const parsed = parseSceneValue(
    makeTestScene({ primitives, tokens }),
    null,
    true,
  );
  expect(parsed.v).toBe(SCENE_SCHEMA_VERSION);
  expect(parsed.primitives.length).toBe(primitives.length);
  expect(parsed.tokens.length).toBe(tokens.length);
}
