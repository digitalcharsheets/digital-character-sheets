import { describe, expect, it } from 'vitest';

import {
  restoreSceneDraft,
  sceneDraftToastKey,
} from '@/components/scene/scene-draft-upgrade';
import {
  SCENE_SCHEMA_VERSION,
  type ScenePathPrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  arcSeg,
  cubic,
  GROUP_ID,
  line,
  LOCATION_ID,
  openContour,
  pt,
  rawV6,
  testArc,
  testPath,
  testPortal,
  testToken,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Черновик сцены: цепочка v5–v8→v9 и применимость к серверной ревизии через
 * публичный `restoreSceneDraft` (сырой JSON в памяти вместо sessionStorage).
 * Чистый слой без React: исходы `restored`/`future`/`unsupported`/`corrupt`/
 * `outdated`; `legacy`-геометрия не снапится, а `matrix`/`texture` в старых
 * версиях не теряются молча.
 */

const PARTY = 'p_AAAAAAAAAA';
const BASE = makeTestScene();
const SERVER_UPDATED_AT = '2026-12-16T10:00:00.000Z';

/** Прямоугольник с off-grid `x` (legacy) и произвольными правками полей. */
const rect = (overrides: Record<string, unknown> = {}) => ({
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

const LEGACY_RECT = rect();
const MATRIX_RECT = rect({
  x: 4,
  y: 4,
  w: 6,
  h: 3,
  matrix: [1, 0, 0, 1, 0.5, 0.5],
});
const BAD_TOKEN = testToken({ kind: 'pc', memberId: 'm_bad' });
const STRONG_TOKEN = testToken({ texture: 'strong' });
const TEXTURE_PORTAL = testPortal({ texture: 'soft' });
const TEXTURE_PORTAL_DRAFT = draftV(8, {
  locationId: LOCATION_ID,
  portals: [TEXTURE_PORTAL],
});
const MATRIX_ARC = testArc({ matrix: [1, 0, 0, 1, 0, 0] });
const BAD_GRID = { cols: 0, rows: 16, unit: 'ft', size: 5 };

const OFF_GRID_ARC = testArc({
  cx: 8.5,
  cy: 8.25,
  rx: 3.1,
  ry: 2.9,
  start: 10.5,
  end: 200.25,
});

const OFF_GRID_PATH = testPath({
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
function draftV(
  version: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const { v: _v, texture: _texture, ...base } = BASE;
  return {
    ...base,
    v: version,
    ...(version === SCENE_SCHEMA_VERSION ? { texture: 'off' } : {}),
    ...overrides,
  };
}

const sceneWith = (primitive: unknown, version = 9) =>
  draftV(version, { primitives: [primitive] });
const noVersion = () => {
  const { v: _v, ...rest } = draftV(9);
  return rest;
};
const noTexture = () => {
  const { texture: _t, ...rest } = draftV(9);
  return rest;
};

/**
 * Одноключевая память вместо sessionStorage: восстановление идёт публичным
 * `restoreSceneDraft`, а `stored()` показывает, что запись израсходована.
 */
function restore(draft: unknown, record: SceneRecord = BASE) {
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
    outcome: restoreSceneDraft(PARTY, BASE.id, record, storage),
    stored: () => stored,
  };
}

function restored(draft: unknown, record: SceneRecord = BASE) {
  const { outcome, stored } = restore(draft, record);
  if (outcome.status !== 'restored') {
    throw new Error(`expected restored, got ${outcome.status}`);
  }
  expect(stored()).toBeNull();
  return outcome;
}

function dropped(
  draft: unknown,
  status: 'outdated' | 'future' | 'unsupported' | 'corrupt',
) {
  const { outcome, stored } = restore(draft);
  expect(outcome).toEqual({ status });
  expect(stored()).toBeNull();
}

describe('restoreSceneDraft: цепочка v5–v8 → v9', () => {
  it('v9: правки и texture как есть, upgradedFrom null; v8 → v9 добавляет texture off', () => {
    const fromV9 = restored(makeTestScene({ name: 'Правка', texture: 'soft' }));
    expect(fromV9.upgradedFrom).toBeNull();
    expect(fromV9.scene).toMatchObject({
      v: 9,
      name: 'Правка',
      texture: 'soft',
    });
    const fromV8 = restored(
      draftV(8, { name: 'Draft v8', primitives: [MATRIX_RECT] }),
    );
    expect(fromV8).toMatchObject({ upgradedFrom: 8 });
    expect(fromV8.scene).toMatchObject({
      v: 9,
      texture: 'off',
      name: 'Draft v8',
    });
    expect(fromV8.scene.primitives[0].matrix).toEqual([1, 0, 0, 1, 0.5, 0.5]);
  });

  it('v7 → v9: arc/path/группа целы, matrix не появляется, upgradedFrom 7', () => {
    const outcome = restored(
      draftV(7, {
        name: 'Draft v7',
        primitives: [
          testArc({ groupId: GROUP_ID }),
          testPath({ groupId: GROUP_ID }),
        ],
        tokens: [testToken()],
      }),
    );
    expect(outcome).toMatchObject({ upgradedFrom: 7 });
    expect(outcome.scene).toMatchObject({ v: 9, texture: 'off' });
    expect(outcome.scene.primitives).toMatchObject([
      { kind: 'arc', groupId: GROUP_ID },
      { kind: 'path', groupId: GROUP_ID },
    ]);
    for (const primitive of outcome.scene.primitives) {
      expect(primitive).not.toHaveProperty('matrix');
    }
    expect(outcome.scene.tokens).toEqual([testToken()]);
  });

  it('v6 → v9: v6-путь становится контуром C-сегментов, upgradedFrom 6', () => {
    const record = { ...BASE, rev: 2 };
    const outcome = restored(
      rawV6([v6Path({ width: 0.5, label: 'Стена' })], {
        name: 'Draft v6',
        rev: 2,
      }),
      record,
    );
    expect(outcome).toMatchObject({ upgradedFrom: 6 });
    expect(outcome.scene).toMatchObject({ v: 9, texture: 'off', rev: 2 });
    const migrated = outcome.scene.primitives[0] as ScenePathPrimitive;
    expect(migrated).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      width: 0.5,
      label: 'Стена',
    });
    expect(migrated).not.toHaveProperty('points');
    const [contour] = migrated.contours;
    expect(contour.start).toEqual(pt(1, 1));
    expect(contour.segments.map(({ type, x, y }) => [type, x, y])).toEqual([
      ['C', 4, 2],
      ['C', 7, 1],
    ]);
  });

  it('v5 → v9 и v8 → v9: memberId PC-токена сохраняется', () => {
    const token = testToken({ kind: 'pc', memberId: 'm_0000000001' });
    for (const [version, outcome] of [
      [5, restored(draftV(5, { name: 'Draft v5', tokens: [token] }))],
      [8, restored(draftV(8, { tokens: [token] }))],
    ] as const) {
      expect(outcome).toMatchObject({ upgradedFrom: version });
      expect(outcome.scene.tokens).toEqual([token]);
    }
  });
});

describe('restoreSceneDraft: legacy-геометрия без снапа', () => {
  it('v7: off-grid arc/path; v6: дробные опорные точки — без снапа', () => {
    const arcPath = restored(
      draftV(7, { primitives: [OFF_GRID_ARC, OFF_GRID_PATH] }),
    );
    expect(arcPath.scene.primitives[0]).toMatchObject({
      kind: 'arc',
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
      start: 10.5,
      end: 200.25,
      closed: false,
    });
    const [pathContour] = (arcPath.scene.primitives[1] as ScenePathPrimitive)
      .contours;
    expect(pathContour.start).toEqual(pt(1.23, 1.47));
    expect(pathContour.segments[0]).toEqual(line(4.37, 2.63));
    expect(pathContour.segments[1]).toEqual(
      cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44),
    );
    expect(pathContour.segments[2]).toMatchObject({
      type: 'A',
      rx: 1.13,
      ry: 0.87,
      rotation: 20,
      x: 9.41,
      y: 2.15,
    });
    const v6 = restored(
      draftV(6, {
        primitives: [
          v6Path({
            points: [pt(1.3, 1.2), pt(4.4, 2.6), pt(7.1, 0.9)],
            closed: false,
          }),
        ],
      }),
    );
    const [v6Contour] = (v6.scene.primitives[0] as ScenePathPrimitive).contours;
    expect(v6Contour.start).toEqual(pt(1.3, 1.2));
    const [first, second] = v6Contour.segments;
    // Catmull-Rom 1/6 от дробных опорных точек: c1 = P1 + (P2 − P0)/6.
    expect(first).toMatchObject({
      type: 'C',
      c1x: 1.3 + (4.4 - 1.3) / 6,
      c1y: 1.2 + (2.6 - 1.2) / 6,
      x: 4.4,
      y: 2.6,
    });
    expect(second).toMatchObject({ x: 7.1, y: 0.9 });
  });

  it('legacy off-grid rect (v8 и v9) читается мягко, как с диска', () => {
    const v8 = restored(draftV(8, { primitives: [LEGACY_RECT] }));
    const v9 = restored(
      makeTestScene({
        primitives: [
          LEGACY_RECT as unknown as SceneRecord['primitives'][number],
        ],
      }),
    );
    for (const outcome of [v8, v9]) {
      expect(outcome.scene.primitives[0]).toMatchObject({
        kind: 'rect',
        x: 1.3,
        w: 2,
      });
    }
  });
});

describe('restoreSceneDraft: версии и отказы', () => {
  it.each([
    ['v4', draftV(4), 'unsupported'],
    ['v10', draftV(10), 'future'],
    ['v42', draftV(42), 'future'],
  ] as const)('%s → %s', (_name, draft, status) => {
    dropped(draft, status);
  });
  it.each([
    ['null', null],
    ['строка', '"scene"'],
    ['массив', []],
    ['число', 9],
    ['битый JSON', '{не json'],
    ['без v', noVersion()],
    ['v строкой', draftV(9, { v: '9' })],
    ['v дробное', draftV(9, { v: 9.5 })],
    ['v NaN', { ...draftV(9), v: Number.NaN }],
  ])('%s → corrupt', (_name, draft) => {
    dropped(draft, 'corrupt');
  });

  it.each([
    ['v9 без texture', noTexture()],
    ['v9 с чужим texture', draftV(9, { texture: 'neon' })],
    ['v9 с matrix на сцене', draftV(9, { matrix: [1, 0, 0, 1, 0, 0] })],
    ['v9 с битой сеткой', draftV(9, { grid: BAD_GRID })],
    ['v9: matrix за холстом', sceneWith(rect({ matrix: [1, 0, 0, 1, 25, 0] }))],
    ['v9 с чужим kind', sceneWith(rect({ kind: 'blob' }))],
    ['v9 с битым memberId', draftV(9, { tokens: [BAD_TOKEN] })],
  ])('%s → corrupt', (_name, draft) => {
    dropped(draft, 'corrupt');
  });

  it.each([
    ['v8: texture в сцене', draftV(8, { texture: 'soft' })],
    ['v8: texture в примитиве', sceneWith(rect({ texture: 'off' }), 8)],
    ['v8: texture в токене', draftV(8, { tokens: [STRONG_TOKEN] })],
    ['v8: texture в портале', TEXTURE_PORTAL_DRAFT],
    ['v7: matrix в сцене', draftV(7, { matrix: [1, 0, 0, 1, 0, 0] })],
    ['v7: texture в сцене', draftV(7, { texture: 'off' })],
    ['v7: matrix в примитиве', sceneWith(MATRIX_ARC, 7)],
    ['v6: texture', rawV6([], { texture: 'off' })],
    ['v6: matrix', sceneWith(rect({ matrix: [1, 0, 0, 1, 0, 0] }), 6)],
    ['v6: arc', sceneWith(testArc(), 6)],
    ['v5: matrix в сцене', draftV(5, { matrix: [1, 0, 0, 1, 0, 0] })],
    ['v5: texture в сцене', draftV(5, { texture: 'off' })],
  ])('%s → corrupt, а не тихая потеря', (_name, draft) => {
    dropped(draft, 'corrupt');
  });
});

describe('restoreSceneDraft: применимость к серверной сцене', () => {
  it('совпадение id/rev: правки из черновика, id/rev/updatedAt серверные', () => {
    const outcome = restored(
      draftV(8, {
        name: 'Draft name',
        updatedAt: '2026-12-10T00:00:00.000Z',
      }),
      { ...BASE, updatedAt: SERVER_UPDATED_AT },
    );
    expect(outcome.scene).toMatchObject({
      id: BASE.id,
      rev: BASE.rev,
      updatedAt: SERVER_UPDATED_AT,
      name: 'Draft name',
      v: 9,
      texture: 'off',
    });
    expect(outcome.upgradedFrom).toBe(8);
  });

  it('другая rev или чужой id → outdated, запись сброшена', () => {
    dropped(draftV(9, { rev: 2 }), 'outdated');
    dropped(draftV(7, { rev: 5 }), 'outdated');
    dropped(draftV(9, { id: 'sc_BBBBBBBBBB' }), 'outdated');
  });

  it('тосты: future → draftUnsupported, unsupported/corrupt → draftInvalid', () => {
    expect(sceneDraftToastKey('future')).toBe('scenes.draftUnsupported');
    expect(sceneDraftToastKey('unsupported')).toBe('scenes.draftInvalid');
    expect(sceneDraftToastKey('corrupt')).toBe('scenes.draftInvalid');
  });
});
