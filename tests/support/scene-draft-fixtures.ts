import { expect } from 'vitest';

import { restoreSceneDraft } from '@/components/scene/scene-draft-upgrade';
import {
  SCENE_SCHEMA_VERSION,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  arcSeg,
  cubic,
  line,
  LOCATION_ID,
  openContour,
  pt,
  testArc,
  testPath,
  testPortal,
  testToken,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE DRAFT TEST FIXTURES ──────────────────────────────────
 * Общие фикстуры и обвязка тестов черновика сцены: базовая сцена, сырые
 * черновики v5–v11, legacy/off-grid примеры, хранилище в памяти и исходы
 * `restored`/`dropped`. Вынесено из `scene-draft-upgrade.test.ts`, чтобы файл
 * оставался в лимите 400 строк, а `scene-draft-storage.test.ts` мог делить те
 * же данные.
 */

export const DRAFT_PARTY = 'p_AAAAAAAAAA';
export const DRAFT_BASE = makeTestScene();
export const SERVER_UPDATED_AT = '2026-12-16T10:00:00.000Z';

/** Прямоугольник с off-grid `x` (legacy) и произвольными правками полей. */
export const draftRect = (overrides: Record<string, unknown> = {}) => ({
  id: 'sp_0000000001',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 1.3,
  y: 1,
  w: 2,
  h: 2,
  ...overrides,
});

export const LEGACY_RECT = draftRect();
export const MATRIX_RECT = draftRect({
  x: 4,
  y: 4,
  w: 6,
  h: 3,
  matrix: [1, 0, 0, 1, 0.5, 0.5],
});
export const BAD_TOKEN = testToken({ kind: 'pc', memberId: 'm_bad' });
export const STRONG_TOKEN = testToken({ texture: 'strong' });
const TEXTURE_PORTAL = testPortal({ texture: 'soft' });
export const TEXTURE_PORTAL_DRAFT = draftV(8, {
  locationId: LOCATION_ID,
  portals: [TEXTURE_PORTAL],
});
export const MATRIX_ARC = testArc({ matrix: [1, 0, 0, 1, 0, 0] });
export const BAD_GRID = { cols: 0, rows: 16, unit: 'ft', size: 5 };

export const OFF_GRID_ARC = testArc({
  cx: 8.5,
  cy: 8.25,
  rx: 3.1,
  ry: 2.9,
  start: 10.5,
  end: 200.25,
});

/**
 * Фигуры с `width` (v11): по одной на каждый вид-носитель толщины. В
 * v10-черновике такое поле — ошибка старой схемы (`corrupt`), в v11 —
 * штатное значение; объекты общие для тестов upgrade и restore.
 */
export const WIDTH_PRIMITIVES: ReadonlyArray<
  readonly [string, ScenePrimitive]
> = [
  [
    'rect',
    {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 2,
      y: 2,
      w: 3,
      h: 2,
      width: 1.2,
    },
  ],
  [
    'ellipse',
    {
      id: 'sp_0000000002',
      kind: 'ellipse',
      role: 'wall',
      opacity: 1,
      cx: 6,
      cy: 6,
      rx: 2,
      ry: 1.5,
      width: 1.2,
    },
  ],
  [
    'polygon',
    {
      id: 'sp_0000000003',
      kind: 'polygon',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 6, y: 6 },
      ],
      width: 1.2,
    },
  ],
  [
    'замкнутая arc',
    {
      id: 'sp_0000000004',
      kind: 'arc',
      role: 'wall',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 2,
      start: 0,
      end: 180,
      closed: true,
      width: 1.2,
    },
  ],
];

export const OFF_GRID_PATH = testPath({
  contours: [
    openContour(
      [
        line(4.37, 2.63),
        cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44),
        arcSeg({ rx: 1.13, ry: 0.87, x: 9.41, y: 2.15, rotation: 20 }),
      ],
      pt(1.23, 1.47),
    ),
  ],
});

/** Сырой черновик нужной версии на базе валидной сцены `makeTestScene`. */
export function draftV(
  version: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const { v: _v, texture: _texture, ...base } = DRAFT_BASE;
  return {
    ...base,
    v: version,
    // `texture` появился в v9 и обязателен в v9–v11; в v5–v8 его не было.
    ...(version >= 9 ? { texture: 'off' } : {}),
    ...overrides,
  };
}

export const sceneWith = (primitive: unknown, version = SCENE_SCHEMA_VERSION) =>
  draftV(version, { primitives: [primitive] });

export const noVersion = () => {
  const { v: _v, ...rest } = draftV(SCENE_SCHEMA_VERSION);
  return rest;
};

export const noTexture = (version = SCENE_SCHEMA_VERSION) => {
  const { texture: _t, ...rest } = draftV(version);
  return rest;
};

/**
 * Одноключевая память вместо sessionStorage: восстановление идёт публичным
 * `restoreSceneDraft`, а `stored()` показывает, что запись израсходована.
 */
function restoreDraft(draft: unknown, record: SceneRecord = DRAFT_BASE) {
  let stored: string | null =
    typeof draft === 'string' ? draft : JSON.stringify(draft);
  const storage = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
    removeItem: () => {
      stored = null;
    },
  };
  return {
    outcome: restoreSceneDraft(DRAFT_PARTY, DRAFT_BASE.id, record, storage),
    stored: () => stored,
  };
}

export function restored(draft: unknown, record: SceneRecord = DRAFT_BASE) {
  const { outcome, stored } = restoreDraft(draft, record);
  if (outcome.status !== 'restored') {
    throw new Error(`expected restored, got ${outcome.status}`);
  }
  expect(stored()).toBeNull();
  return outcome;
}

export function dropped(
  draft: unknown,
  status: 'outdated' | 'future' | 'unsupported' | 'corrupt',
) {
  const { outcome, stored } = restoreDraft(draft);
  expect(outcome).toEqual({ status });
  expect(stored()).toBeNull();
}
