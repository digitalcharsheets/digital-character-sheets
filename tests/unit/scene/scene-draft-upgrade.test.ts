import { describe, expect, it } from 'vitest';

import { sceneDraftToastKey } from '@/components/scene/scene-draft-upgrade';
import type { ScenePathPrimitive, SceneRecord } from '@/lib/scene';

import {
  cubic,
  GROUP_ID,
  line,
  pt,
  rawV6,
  testArc,
  testPath,
  testToken,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import {
  BAD_GRID,
  BAD_TOKEN,
  DRAFT_BASE as BASE,
  draftV,
  dropped,
  LEGACY_RECT,
  MATRIX_ARC,
  MATRIX_RECT,
  noTexture,
  noVersion,
  OFF_GRID_ARC,
  OFF_GRID_PATH,
  draftRect as rect,
  restored,
  sceneWith,
  SERVER_UPDATED_AT,
  STRONG_TOKEN,
  TEXTURE_PORTAL_DRAFT,
  WIDTH_PRIMITIVES,
} from '@tests/support/scene-draft-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

describe('restoreSceneDraft: цепочка v5–v9 → v11, v10 → v11 и текущий v11', () => {
  it('v11: правки, texture и token.groupId как есть, upgradedFrom null', () => {
    const grouped = makeTestScene({
      name: 'Правка',
      texture: 'soft',
      tokens: [
        testToken({ id: 'tk_AAAAAAAAAA', groupId: GROUP_ID }),
        testToken({ id: 'tk_BBBBBBBBBB', groupId: GROUP_ID }),
      ],
    });
    const current = restored(grouped);
    expect(current.upgradedFrom).toBeNull();
    expect(current.scene).toMatchObject({
      v: 11,
      name: 'Правка',
      texture: 'soft',
    });
    expect(current.scene.tokens.map((token) => token.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
    ]);
  });

  it('v10 → v11: тождественный upgrade, token.groupId и правки целы, upgradedFrom 10', () => {
    const { v: _current, ...grouped } = makeTestScene({
      name: 'Draft v10',
      texture: 'soft',
      tokens: [
        testToken({ id: 'tk_AAAAAAAAAA', groupId: GROUP_ID }),
        testToken({ id: 'tk_BBBBBBBBBB', groupId: GROUP_ID }),
      ],
    });
    const fromV10 = restored(draftV(10, grouped));
    expect(fromV10).toMatchObject({ upgradedFrom: 10 });
    expect(fromV10.scene).toMatchObject({
      v: 11,
      name: 'Draft v10',
      texture: 'soft',
    });
    expect(fromV10.scene.tokens.map((token) => token.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
    ]);
  });

  it('v9 → v11: тождественный upgrade, texture и правки целы, upgradedFrom 9', () => {
    const fromV9 = restored(draftV(9, { name: 'Draft v9', texture: 'soft' }));
    expect(fromV9).toMatchObject({ upgradedFrom: 9 });
    expect(fromV9.scene).toMatchObject({
      v: 11,
      name: 'Draft v9',
      texture: 'soft',
    });
  });

  it('v8 → v11 добавляет texture off, matrix сохраняется', () => {
    const fromV8 = restored(
      draftV(8, { name: 'Draft v8', primitives: [MATRIX_RECT] }),
    );
    expect(fromV8).toMatchObject({ upgradedFrom: 8 });
    expect(fromV8.scene).toMatchObject({
      v: 11,
      texture: 'off',
      name: 'Draft v8',
    });
    expect(fromV8.scene.primitives[0].matrix).toEqual([1, 0, 0, 1, 0.5, 0.5]);
  });

  it('v7 → v11: arc/path/группа целы, matrix не появляется, upgradedFrom 7', () => {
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
    expect(outcome.scene).toMatchObject({ v: 11, texture: 'off' });
    expect(outcome.scene.primitives).toMatchObject([
      { kind: 'arc', groupId: GROUP_ID },
      { kind: 'path', groupId: GROUP_ID },
    ]);
    for (const primitive of outcome.scene.primitives) {
      expect(primitive).not.toHaveProperty('matrix');
    }
    expect(outcome.scene.tokens).toEqual([testToken()]);
  });

  it('v6 → v11: v6-путь становится контуром C-сегментов, upgradedFrom 6', () => {
    const record = { ...BASE, rev: 2 };
    const outcome = restored(
      rawV6([v6Path({ width: 0.5, label: 'Стена' })], {
        name: 'Draft v6',
        rev: 2,
      }),
      record,
    );
    expect(outcome).toMatchObject({ upgradedFrom: 6 });
    expect(outcome.scene).toMatchObject({ v: 11, texture: 'off', rev: 2 });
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

  it('v5 → v11, v8 → v11, v9 → v11 и v10 → v11: memberId PC-токена сохраняется', () => {
    const token = testToken({ kind: 'pc', memberId: 'm_0000000001' });
    for (const [version, outcome] of [
      [5, restored(draftV(5, { name: 'Draft v5', tokens: [token] }))],
      [8, restored(draftV(8, { tokens: [token] }))],
      [9, restored(draftV(9, { tokens: [token] }))],
      [10, restored(draftV(10, { tokens: [token] }))],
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

  it('legacy off-grid rect (v8–v11) читается мягко, как с диска', () => {
    const v8 = restored(draftV(8, { primitives: [LEGACY_RECT] }));
    const v9 = restored(draftV(9, { primitives: [LEGACY_RECT] }));
    const v10 = restored(draftV(10, { primitives: [LEGACY_RECT] }));
    const v11 = restored(
      makeTestScene({
        primitives: [
          LEGACY_RECT as unknown as SceneRecord['primitives'][number],
        ],
      }),
    );
    for (const outcome of [v8, v9, v10, v11]) {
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
    ['v12', draftV(12), 'future'],
    ['v42', draftV(42), 'future'],
  ] as const)('%s → %s', (_name, draft, status) => {
    dropped(draft, status);
  });
  it.each([
    ['null', null],
    ['строка', '"scene"'],
    ['массив', []],
    ['число', 10],
    ['битый JSON', '{не json'],
    ['без v', noVersion()],
    ['v строкой', draftV(11, { v: '11' })],
    ['v дробное', draftV(11, { v: 11.5 })],
    ['v NaN', { ...draftV(11), v: Number.NaN }],
  ])('%s → corrupt', (_name, draft) => {
    dropped(draft, 'corrupt');
  });

  it.each([
    ['v11 без texture', noTexture()],
    ['v11 с чужим texture', draftV(11, { texture: 'neon' })],
    ['v10 без texture', noTexture(10)],
    ['v10 с чужим texture', draftV(10, { texture: 'neon' })],
    ['v9 без texture', noTexture(9)],
    ['v9 с чужим texture', draftV(9, { texture: 'neon' })],
    [
      'v9 с token.groupId',
      draftV(9, {
        tokens: [
          testToken({ groupId: GROUP_ID }),
          testToken({ id: 'tk_BBBBBBBBBB', groupId: GROUP_ID }),
        ],
      }),
    ],
    ['v11 с matrix на сцене', draftV(11, { matrix: [1, 0, 0, 1, 0, 0] })],
    ['v11 с битой сеткой', draftV(11, { grid: BAD_GRID })],
    [
      'v11: matrix за холстом',
      sceneWith(rect({ matrix: [1, 0, 0, 1, 25, 0] })),
    ],
    ['v11 с чужим kind', sceneWith(rect({ kind: 'blob' }))],
    ['v11 с битым memberId', draftV(11, { tokens: [BAD_TOKEN] })],
  ])('%s → corrupt', (_name, draft) => {
    dropped(draft, 'corrupt');
  });

  it.each(WIDTH_PRIMITIVES)(
    'v10: width у %s → corrupt, а не тихая потеря',
    (_name, primitive) => {
      dropped(sceneWith(primitive, 10), 'corrupt');
    },
  );

  it('v11: width у rect/ellipse/polygon/замкнутой arc сохраняется', () => {
    const outcome = restored(
      makeTestScene({
        primitives: WIDTH_PRIMITIVES.map(([, primitive]) => primitive),
      }),
    );
    expect(outcome.upgradedFrom).toBeNull();
    expect(outcome.scene.primitives).toMatchObject(
      WIDTH_PRIMITIVES.map(([, primitive]) => ({
        kind: primitive.kind,
        width: 1.2,
      })),
    );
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
      v: 11,
      texture: 'off',
    });
    expect(outcome.upgradedFrom).toBe(8);
  });

  it('другая rev или чужой id → outdated, запись сброшена', () => {
    dropped(draftV(10, { rev: 2 }), 'outdated');
    dropped(draftV(7, { rev: 5 }), 'outdated');
    dropped(draftV(10, { id: 'sc_BBBBBBBBBB' }), 'outdated');
  });

  it('тосты: future → draftUnsupported, unsupported/corrupt → draftInvalid', () => {
    expect(sceneDraftToastKey('future')).toBe('scenes.draftUnsupported');
    expect(sceneDraftToastKey('unsupported')).toBe('scenes.draftInvalid');
    expect(sceneDraftToastKey('corrupt')).toBe('scenes.draftInvalid');
  });
});
