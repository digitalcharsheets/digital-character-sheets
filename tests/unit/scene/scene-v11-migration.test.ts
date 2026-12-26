import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  SCENE_SCHEMA_VERSION,
  upgradeSceneV10,
  type SceneMatrix,
  type SceneToken,
} from '@/lib/scene';

import {
  GROUP_ID,
  LOCATION_ID,
  testArc,
  testInitiative,
  testLabel,
  testPath,
  testPortal,
  testToken,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Переход v10 → v11: преобразование тождественное (`v: 11`, поля как есть).
 * `texture`, `matrix`, группы примитивов и токенов, порталы, токены,
 * инициатива, родитель, `rev` и даты сохраняются; `width` у rect/ellipse/
 * polygon/замкнутой arc в v10 не существовал и даёт `null` (иначе невалидный
 * старый вход стал бы валидным v11). `width` у polyline/открытой arc/path
 * был и в v10 — переносится. v11 strict и цепочки старых версий — в
 * `scene-v10-migration.test.ts`/`scene-v9-migration.test.ts`.
 */

const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];
const TOKEN_GROUP = 'grp_0000000002';

function rawV10(
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  return { ...makeTestScene(), v: 10, primitives, ...overrides };
}

function rectWith(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...overrides,
  };
}

describe('ленивое чтение v10 → v11', () => {
  it('v10 читается тождественно: группы токенов, matrix, порталы и ревизия целы', () => {
    const tokens = [
      testToken({ groupId: TOKEN_GROUP }),
      testToken({ id: 'tk_0000000002', groupId: TOKEN_GROUP }),
    ];
    const raw = rawV10(
      [
        rectWith({ groupId: GROUP_ID, matrix: ROTATE_90 }),
        testPath({ id: 'sp_0000000002', width: 0.4 }),
        testLabel({ id: 'sp_0000000003', matrix: ROTATE_90 }),
      ],
      {
        texture: 'soft',
        rev: 7,
        locationId: LOCATION_ID,
        portals: [testPortal()],
        tokens,
        initiative: testInitiative(),
      },
    );
    const parsed = normalizeSceneRecord(raw)!;
    expect(parsed).toMatchObject({
      v: 12,
      texture: 'soft',
      rev: 7,
      locationId: LOCATION_ID,
      tokens,
      portals: [testPortal()],
      initiative: testInitiative(),
    });
    expect(parsed.primitives[0]).toMatchObject({
      kind: 'rect',
      groupId: GROUP_ID,
      matrix: ROTATE_90,
    });
    expect(parsed.primitives[1]).toMatchObject({ kind: 'path', width: 0.4 });
    // Ленивое чтение не бампает rev и не переписывает даты.
    expect(parsed.rev).toBe(raw.rev);
    expect(parsed.updatedAt).toBe(raw.updatedAt);
    // upgradeSceneV10 даёт ту же v11-запись тождественно.
    expect(upgradeSceneV10(raw)).toEqual(parsed);
  });

  it('v10 с width у rect/ellipse/polygon/замкнутой arc даёт null', () => {
    const cases: Array<Record<string, unknown>> = [
      rectWith({ width: 0.5 }),
      {
        id: 'sp_0000000012',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 8,
        cy: 8,
        rx: 2,
        ry: 1,
        width: 0.5,
      },
      {
        id: 'sp_0000000013',
        kind: 'polygon',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 6, y: 2 },
          { x: 4, y: 5 },
        ],
        width: 0.5,
      },
      testArc({ closed: true, width: 0.5, id: 'sp_0000000014' }),
    ];
    for (const primitive of cases) {
      const raw = rawV10([primitive]);
      expect(normalizeSceneRecord(raw), String(primitive.kind)).toBeNull();
      expect(upgradeSceneV10(raw), String(primitive.kind)).toBeNull();
    }
    // Тот же width у polyline/open arc/path — законная v10-запись.
    const legal = rawV10([
      {
        id: 'sp_0000000015',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 6, y: 2 },
        ],
        width: 0.5,
      },
      testArc({ id: 'sp_0000000016', width: 0.35 }),
      testPath({ id: 'sp_0000000017', width: 0.45 }),
    ]);
    expect(upgradeSceneV10(legal)?.primitives).toMatchObject([
      { kind: 'polyline', width: 0.5 },
      { kind: 'arc', width: 0.35 },
      { kind: 'path', width: 0.45 },
    ]);
  });

  it('v10 с битой или смешанной группой токенов — null, а не валидная v11', () => {
    expect(
      normalizeSceneRecord(
        rawV10([rectWith({ groupId: GROUP_ID })], {
          tokens: [
            testToken({ id: 'tk_0000000001', groupId: GROUP_ID }),
            testToken({ id: 'tk_0000000002', groupId: GROUP_ID }),
          ],
        }),
      ),
    ).toBeNull();
    expect(
      upgradeSceneV10(
        rawV10([], {
          tokens: [testToken({ groupId: 'grp_bad' }) as SceneToken],
        }),
      ),
    ).toBeNull();
  });

  it('upgradeSceneV10 берёт только v10 и не трогает v11/v9/v8/мусор', () => {
    expect(upgradeSceneV10(rawV10())).toMatchObject({ v: 12 });
    expect(upgradeSceneV10(makeTestScene())).toBeNull();
    expect(upgradeSceneV10({ ...rawV10(), v: 9 })).toBeNull();
    expect(upgradeSceneV10({ ...rawV10(), v: 8 })).toBeNull();
    expect(upgradeSceneV10(null)).toBeNull();
    expect(upgradeSceneV10('oops')).toBeNull();
  });

  it('lenientGeometry для v10 — только по опции: off-grid rect', () => {
    const legacy = rawV10([rectWith({ x: 1.3, y: 1, w: 2, h: 2 })]);
    expect(upgradeSceneV10(legacy)).toBeNull();
    expect(
      upgradeSceneV10(legacy, new Set(), { lenientGeometry: true }),
    ).toMatchObject({ v: 12 });
    expect(normalizeSceneRecord(legacy)?.primitives[0]).toMatchObject({
      x: 1.3,
    });
  });
});

describe('границы версий v12', () => {
  it('SCENE_SCHEMA_VERSION = 12; v12 strict, v13+ не читается', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(12);
    const withWidth = makeTestScene({
      primitives: [rectWith({ width: 0.5, wallMode: 'area' }) as never],
    });
    expect(normalizeSceneRecord(withWidth)).toEqual(withWidth);
    for (const version of [13, 14]) {
      expect(
        normalizeSceneRecord({ ...makeTestScene(), v: version }),
        `v${version}`,
      ).toBeNull();
    }
  });

  it('v12 strict: width у всех фигур сохраняется, невалидный — ошибка', () => {
    const primitives = [
      rectWith({ width: 0.1 }),
      {
        id: 'sp_0000000012',
        kind: 'ellipse',
        role: 'door',
        opacity: 1,
        cx: 8,
        cy: 8,
        rx: 2,
        ry: 1,
        width: 2,
      },
      {
        id: 'sp_0000000013',
        kind: 'polygon',
        role: 'hazard',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 6, y: 2 },
          { x: 4, y: 5 },
        ],
        width: 0.75,
      },
      testArc({ closed: true, width: 1.5, id: 'sp_0000000014' }),
    ];
    const parsed = normalizeSceneRecord(
      makeTestScene({ primitives: primitives as never }),
    )!;
    expect(parsed.v).toBe(12);
    expect(
      parsed.primitives.map((item) => 'width' in item && item.width),
    ).toEqual([0.1, 2, 0.75, 1.5]);
  });
});
