import type {
  CatmullRomBezier,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * Общие конструкторы и фикстуры тестов валидации/миграции сцены v7:
 * геометрия `arc`/v7-`path`, v6-путь и сырые v6-сцены, базовые примитивы.
 * Вынесены в support, чтобы strict-тесты v7, `arc`/`svgArcCenter`, миграция,
 * v6 и проверка сетки 0.5 не повторяли одни и те же заготовки.
 */

export const PATH_ID = 'sp_0123456789';
export const ARC_ID = 'sp_ABCDEFGHJK';
export const GROUP_ID = 'grp_0123456789';
export const LOCATION_ID = 'loc_0000000001';
export const TOKEN_ID = 'tk_0123456789';
export const PORTAL_ID = 'po_0000000001';
export const TARGET_SCENE_ID = 'sc_BBBBBBBBBB';

export const pt = (x: number, y: number): ScenePoint => ({ x, y });
export const line = (x: number, y: number) => ({ type: 'L', x, y });
export const cubic = (
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x: number,
  y: number,
) => ({ type: 'C', c1x, c1y, c2x, c2y, x, y });

export interface ArcSegSpec {
  rx: number;
  ry: number;
  x: number;
  y: number;
  rotation?: number;
  largeArc?: boolean;
  sweep?: boolean;
}

export const arcSeg = ({
  rx,
  ry,
  x,
  y,
  rotation = 0,
  largeArc = false,
  sweep = true,
}: ArcSegSpec) => ({ type: 'A', rx, ry, rotation, largeArc, sweep, x, y });

/** Кубика Catmull-Rom → C-сегмент v7 (та же формула, что у миграции). */
export const toCubicSegment = (bezier: CatmullRomBezier) =>
  cubic(
    bezier.c1.x,
    bezier.c1.y,
    bezier.c2.x,
    bezier.c2.y,
    bezier.end.x,
    bezier.end.y,
  );

export const openContour = (
  segments: unknown[],
  start: ScenePoint = pt(1, 1),
) => ({ closed: false, start, segments });

export const closedContour = (
  segments: unknown[],
  start: ScenePoint = pt(1, 1),
) => ({ closed: true, start, segments });

/** Сцена v7 из общей фикстуры для strict-разбора, PATCH и миграции. */
export function validationScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return makeTestScene(overrides);
}

export function withPrimitives(...primitives: unknown[]): SceneRecord {
  return validationScene({ primitives: primitives as ScenePrimitive[] });
}

export function withTokens(...tokens: unknown[]): SceneRecord {
  return validationScene({ tokens: tokens as SceneToken[] });
}

/** Параметрическая дуга, валидная на сетке 24×16 (по умолчанию open 0…180°). */
export function testArc(overrides: Record<string, unknown> = {}) {
  return {
    id: ARC_ID,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 3,
    start: 0,
    end: 180,
    closed: false,
    ...overrides,
  };
}

/** v7-путь по умолчанию: открытый контур L→C в сетке 24×16. */
export function testPath(overrides: Record<string, unknown> = {}) {
  return {
    id: PATH_ID,
    kind: 'path',
    role: 'floor',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [openContour([line(4, 2), cubic(5, 1, 6, 1, 7, 2)])],
    ...overrides,
  };
}

export const testPathWith = (
  contour: unknown,
  overrides: Record<string, unknown> = {},
) => testPath({ contours: [contour], ...overrides });

/** v6-путь (`points`/`closed`) для проверок ленивой миграции. */
export function v6Path(overrides: Record<string, unknown> = {}) {
  return {
    id: PATH_ID,
    kind: 'path',
    role: 'wall',
    points: [pt(1, 1), pt(4, 2), pt(7, 1)],
    closed: false,
    ...overrides,
  };
}

/**
 * Сырая v6-запись сцены: те же поля, что у v7, но `v: 6`. Поля `texture` в v6
 * не было, поэтому базовую фикстуру v9 очищаем от него; тест, проверяющий
 * отказ v6 с `texture`, передаёт его в `overrides`.
 */
export function rawV6(primitives: unknown[] = [], overrides: object = {}) {
  const { texture: _texture, ...base } = makeTestScene();
  return { ...base, v: 6, primitives, ...overrides };
}

/** Метка по умолчанию: координаты на сетке 0.5, id не пересекается с фигурами. */
export function testLabel(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_ABCDEFGHJK',
    kind: 'label',
    x: 2,
    y: 2,
    text: 'Метка',
    opacity: 1,
    ...overrides,
  };
}

export function testPortal(overrides: Record<string, unknown> = {}) {
  return {
    id: PORTAL_ID,
    targetSceneId: TARGET_SCENE_ID,
    x: 2,
    y: 3,
    ...overrides,
  };
}

export function testToken(overrides: Record<string, unknown> = {}): SceneToken {
  return {
    id: TOKEN_ID,
    kind: 'enemy',
    label: 'Гоблин',
    x: 1,
    y: 1,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  } as SceneToken;
}

/** Инициатива с одной строкой токена: разных сцен — разные раунд/ход/бросок. */
export function testInitiative(
  round = 1,
  turnTokenId: string | null = null,
  value = 12,
) {
  return {
    enabled: true,
    round,
    turnTokenId,
    entries: [{ tokenId: TOKEN_ID, value }],
  };
}
