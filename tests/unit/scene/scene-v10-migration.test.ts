import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  upgradeSceneV9,
  type SceneMatrix,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import {
  GROUP_ID,
  LOCATION_ID,
  rawV6,
  testArc,
  testInitiative,
  testLabel,
  testPath,
  testPortal,
  testToken,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Переход v9 → v11 (через тождественный 9→10→11): поля v9 как есть, `v: 11`;
 * `token.groupId` в v9 не существовал и даёт `null`; `width` у rect/ellipse/
 * polygon/замкнутой arc появился только в v11 и в v9 тоже даёт `null`;
 * `texture`, `matrix`, группы примитивов, порталы, токены, инициатива,
 * родитель, `rev` и даты сохраняются. Цепочка v5–v8 → v11 проверяется здесь
 * же; v10 → v11 — в `scene-v11-migration.test.ts`, подробности ленивого
 * чтения — в `scene-v9-migration.test.ts`.
 */

const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];

function rawV9(
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  return { ...makeTestScene(), v: 9, primitives, ...overrides };
}

function rectWith(matrix: unknown) {
  return {
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    matrix,
  };
}

describe('ленивое чтение v9 → v11', () => {
  it('v9 читается тождественно: texture, matrix, группа, порталы и ревизия целы', () => {
    const raw = rawV9(
      [
        rectWith(ROTATE_90),
        testPath({ id: 'sp_0000000002', groupId: GROUP_ID }),
        testLabel({ id: 'sp_0000000003', matrix: ROTATE_90 }),
      ],
      {
        texture: 'soft',
        rev: 7,
        locationId: LOCATION_ID,
        portals: [testPortal()],
        tokens: [testToken()],
        initiative: testInitiative(),
      },
    );
    const parsed = normalizeSceneRecord(raw)!;
    expect(parsed).toMatchObject({
      v: 11,
      texture: 'soft',
      rev: 7,
      locationId: LOCATION_ID,
      tokens: [testToken()],
      portals: [testPortal()],
      initiative: testInitiative(),
    });
    for (const primitive of parsed.primitives) {
      if (primitive.kind !== 'path')
        expect(primitive.matrix).toEqual(ROTATE_90);
    }
    expect(parsed.primitives[1]).toMatchObject({
      kind: 'path',
      groupId: GROUP_ID,
    });
    // Ленивое чтение не бампает rev и не переписывает даты.
    expect(parsed.rev).toBe(raw.rev);
    expect(parsed.updatedAt).toBe(raw.updatedAt);
    // upgradeSceneV9 даёт ту же v11-запись тождественно.
    expect(upgradeSceneV9(raw)).toEqual(parsed);
  });

  it('v9 с token.groupId или width новых фигур даёт null', () => {
    const tokens = [
      testToken({ groupId: GROUP_ID }),
      testToken({ id: 'tk_0123456788', groupId: GROUP_ID }),
    ];
    expect(normalizeSceneRecord(rawV9([], { tokens }))).toBeNull();
    expect(upgradeSceneV9(rawV9([], { tokens }))).toBeNull();
    // Тот же groupId у примитива и токена — тоже не v9.
    expect(
      normalizeSceneRecord(
        rawV9([testArc({ groupId: GROUP_ID })], {
          tokens: [testToken({ groupId: GROUP_ID })],
        }),
      ),
    ).toBeNull();
    // width у rect/ellipse/polygon/замкнутой arc в v9 не существовал.
    const widthRect = { ...rectWith(undefined), width: 0.5 };
    expect(normalizeSceneRecord(rawV9([widthRect]))).toBeNull();
    expect(upgradeSceneV9(rawV9([widthRect]))).toBeNull();
    expect(
      normalizeSceneRecord(
        rawV9([testArc({ closed: true, width: 0.5, id: 'sp_0000000012' })]),
      ),
    ).toBeNull();
    expect(
      normalizeSceneRecord(
        rawV9([testPath({ id: 'sp_0000000013', width: 0.45 })]),
      )?.primitives[0],
    ).toMatchObject({ kind: 'path', width: 0.45 });
  });

  it('v9 без texture, с битой texture или matrix вне холста — null', () => {
    expect(normalizeSceneRecord(rawV9([], { texture: 'hard' }))).toBeNull();
    const withoutTexture = rawV9() as Record<string, unknown>;
    delete withoutTexture.texture;
    expect(normalizeSceneRecord(withoutTexture)).toBeNull();
    expect(upgradeSceneV9(withoutTexture)).toBeNull();
    expect(
      normalizeSceneRecord(rawV9([rectWith([1, 0, 0, 1, 25, 0])])),
    ).toBeNull();
  });

  it('upgradeSceneV9 берёт только v9 и не трогает v11/v10/v8/мусор', () => {
    expect(upgradeSceneV9(rawV9())).toMatchObject({ v: 11, texture: 'off' });
    expect(upgradeSceneV9(makeTestScene())).toBeNull();
    expect(upgradeSceneV9({ ...rawV9(), v: 10 })).toBeNull();
    expect(upgradeSceneV9({ ...rawV9(), v: 8 })).toBeNull();
    expect(upgradeSceneV9(null)).toBeNull();
    expect(upgradeSceneV9('oops')).toBeNull();
  });

  it('lenientGeometry для v9 — только по опции: off-grid rect', () => {
    const legacy = rawV9([
      {
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1.3,
        y: 1,
        w: 2,
        h: 2,
      },
    ]);
    expect(upgradeSceneV9(legacy)).toBeNull();
    expect(
      upgradeSceneV9(legacy, new Set(), { lenientGeometry: true }),
    ).toMatchObject({ v: 11, texture: 'off' });
    expect(normalizeSceneRecord(legacy)?.primitives[0]).toMatchObject({
      x: 1.3,
    });
  });
});

describe('цепочка v5–v8 → v11', () => {
  it('upgradeSceneV5..V8 возвращают v11 с texture off и без matrix', () => {
    const common = {
      rev: 3,
      locationId: LOCATION_ID,
      portals: [testPortal()],
      tokens: [testToken()],
      initiative: testInitiative(),
    };
    const { texture: _texture, ...v8Base } = makeTestScene();
    const v7Path = testPath({ id: 'sp_0000000001', groupId: GROUP_ID });
    const v6Base = rawV6([v6Path({ groupId: GROUP_ID })], common);
    const upgrades: Array<[string, SceneRecord | null]> = [
      [
        'v8',
        upgradeSceneV8({ ...v8Base, ...common, v: 8, primitives: [v7Path] }),
      ],
      [
        'v7',
        upgradeSceneV7({ ...v8Base, ...common, v: 7, primitives: [v7Path] }),
      ],
      ['v6', upgradeSceneV6({ ...v6Base, v: 6 })],
      ['v5', upgradeSceneV5({ ...v6Base, v: 5 })],
    ];
    for (const [label, record] of upgrades) {
      expect(record, label).toMatchObject({
        v: 11,
        texture: 'off',
        rev: 3,
        locationId: LOCATION_ID,
        tokens: [testToken()],
      });
      expect(record?.primitives[0]).toMatchObject({
        kind: 'path',
        groupId: GROUP_ID,
      });
      expect(record?.primitives[0]).not.toHaveProperty('matrix');
      expect(record?.tokens[0]).not.toHaveProperty('groupId');
    }
    // v11 с группой токенов читается как есть (без upgrade).
    const withGroup = makeTestScene({
      tokens: [
        testToken({ groupId: GROUP_ID }) as SceneToken,
        testToken({ id: 'tk_0123456788', groupId: GROUP_ID }) as SceneToken,
      ],
    });
    expect(normalizeSceneRecord(withGroup)).toEqual(withGroup);
  });
});
