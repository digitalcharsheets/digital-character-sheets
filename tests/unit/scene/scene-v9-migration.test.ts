import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  SCENE_SCHEMA_VERSION,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  type SceneMatrix,
  type SceneRecord,
} from '@/lib/scene';

import {
  GROUP_ID,
  LOCATION_ID,
  pt,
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
 * Ленивое чтение v8 → v11: v8 → v9 → v10 → v11, где v8→v9 добавляет
 * `texture: 'off'`, сохраняя matrix/мир, порталы, токены, инициативу и
 * ревизию; v8 с `texture` в любом месте даёт `null`; v7 → v11 цепочкой
 * v7→v8→v9→v10→v11, v6/v5 → v11; v1–v4 и v12+ не читаются. Явный v9 → v11 —
 * в `scene-v10-migration.test.ts`, v10 → v11 — в
 * `scene-v11-migration.test.ts`, строгий разбор — в
 * `scene-v9-validation.test.ts` и `scene-v10-token-groups.test.ts`,
 * lenient-детали v7/v6 — в `scene-v8-migration.test.ts`.
 */

const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];
const OFF_GRID_RECT = {
  id: 'sp_0000000001',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 1.3,
  y: 1,
  w: 2,
  h: 2,
};

function rawV8(
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  const { texture: _texture, ...base } = makeTestScene();
  return { ...base, v: 8, primitives, ...overrides };
}

function rawV7(
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  const { texture: _texture, ...base } = makeTestScene();
  return { ...base, v: 7, primitives, ...overrides };
}

function rectWith(matrix: unknown, overrides: Record<string, unknown> = {}) {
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
    ...overrides,
  };
}

/** v8-запись с фактурой в разных местах: любое из них обязано дать `null`. */
const V8_WITH_TEXTURE: Array<[string, Record<string, unknown>]> = [
  ['в самой сцене', rawV8([], { texture: 'soft' })],
  ['в примитиве', rawV8([{ ...rectWith(undefined), texture: 'off' }])],
  ['в токене', rawV8([], { tokens: [{ ...testToken(), texture: 'strong' }] })],
  [
    'в портале',
    rawV8([], {
      locationId: LOCATION_ID,
      portals: [{ ...testPortal(), texture: 'soft' }],
    }),
  ],
];

describe('ленивое чтение v8 → v11', () => {
  it('v8 с matrix читается как v11: matrix, мир, ревизия и поля целы, texture off', () => {
    const raw = rawV8(
      [
        rectWith(ROTATE_90),
        testLabel({ id: 'sp_0000000012', matrix: ROTATE_90 }),
      ],
      {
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
      texture: 'off',
      rev: 7,
      locationId: LOCATION_ID,
      tokens: [testToken()],
      portals: [testPortal()],
      initiative: testInitiative(),
    });
    expect(parsed.primitives).toHaveLength(2);
    for (const primitive of parsed.primitives) {
      expect(primitive.matrix).toEqual(ROTATE_90);
    }
    // Ленивое чтение не бампает rev и не переписывает даты.
    expect(parsed.rev).toBe(raw.rev);
    expect(parsed.updatedAt).toBe(raw.updatedAt);
    // upgradeSceneV8 даёт ту же запись v11 с off.
    expect(upgradeSceneV8(raw)).toEqual(parsed);
  });

  it('v8 без matrix: matrix не появляется, texture получает off', () => {
    const parsed = normalizeSceneRecord(
      rawV8([
        testArc({ id: 'sp_0000000001' }),
        testPath({ id: 'sp_0000000002' }),
      ]),
    )!;
    expect(parsed).toMatchObject({ v: 11, texture: 'off' });
    for (const primitive of parsed.primitives) {
      expect(primitive).not.toHaveProperty('matrix');
    }
    expect(parsed.primitives.map((primitive) => primitive.kind)).toEqual([
      'arc',
      'path',
    ]);
  });

  it.each(V8_WITH_TEXTURE)(
    'v8 с texture %s даёт null (и normalize, и upgradeSceneV8)',
    (_name, scene) => {
      expect(normalizeSceneRecord(scene)).toBeNull();
      expect(upgradeSceneV8(scene)).toBeNull();
    },
  );

  it('v8 с token.groupId даёт null: группы токенов появились только в v10', () => {
    const tokens = [testToken({ groupId: GROUP_ID })];
    expect(normalizeSceneRecord(rawV8([], { tokens }))).toBeNull();
    expect(upgradeSceneV8(rawV8([], { tokens }))).toBeNull();
  });

  it('upgradeSceneV8 берёт только v8 и не трогает v11/v10/v9/v7/мусор', () => {
    expect(upgradeSceneV8(rawV8())).toMatchObject({ v: 11, texture: 'off' });
    expect(upgradeSceneV8(makeTestScene())).toBeNull();
    expect(upgradeSceneV8({ ...rawV8(), v: 9 })).toBeNull();
    expect(upgradeSceneV8({ ...rawV8(), v: 10 })).toBeNull();
    expect(upgradeSceneV8(rawV7())).toBeNull();
    expect(upgradeSceneV8(rawV6())).toBeNull();
    expect(upgradeSceneV8(null)).toBeNull();
    expect(upgradeSceneV8('oops')).toBeNull();
  });

  it('v8-мир проверяется как в v8: выход за холст и битая matrix дают null', () => {
    expect(
      normalizeSceneRecord(rawV8([rectWith([1, 0, 0, 1, 25, 0])])),
    ).toBeNull();
    expect(
      normalizeSceneRecord(rawV8([rectWith([1, 2, 2, 4, 0, 0])])),
    ).toBeNull();
    expect(
      normalizeSceneRecord(rawV8([rectWith([200, 0, 0, 1, 0, 0])])),
    ).toBeNull();
    // Мир наружу не ослабляется lenient-режимом.
    expect(
      normalizeSceneRecord(rawV8([rectWith([1, 0, 0, 1, 25, 0])])),
    ).toBeNull();
    expect(
      upgradeSceneV8(rawV8([rectWith([1, 0, 0, 1, 25, 0])]), new Set(), {
        lenientGeometry: true,
      }),
    ).toBeNull();
  });

  it('lenientGeometry для v8 — только по опции: off-grid rect', () => {
    const legacy = rawV8([OFF_GRID_RECT]);
    expect(upgradeSceneV8(legacy)).toBeNull();
    expect(
      upgradeSceneV8(legacy, new Set(), { lenientGeometry: false }),
    ).toBeNull();
    expect(
      upgradeSceneV8(legacy, new Set(), { lenientGeometry: true }),
    ).toMatchObject({ v: 11, texture: 'off' });
    // normalizeSceneRecord читает с диска мягко.
    expect(normalizeSceneRecord(legacy)?.primitives[0]).toMatchObject({
      x: 1.3,
    });
  });
});

describe('ленивое чтение v7/v6/v5 → v11', () => {
  it('v7 поднимается до v11 с texture off; arc/path/группа целы', () => {
    const raw = rawV7(
      [
        testArc({ id: 'sp_0000000001' }),
        testPath({ id: 'sp_0000000002', groupId: GROUP_ID }),
      ],
      { rev: 4, tokens: [testToken()] },
    );
    const parsed = normalizeSceneRecord(raw)!;
    expect(parsed).toMatchObject({
      v: 11,
      texture: 'off',
      rev: 4,
      tokens: [testToken()],
    });
    expect(parsed.primitives[1]).toMatchObject({
      kind: 'path',
      groupId: GROUP_ID,
    });
    expect(parsed.primitives[0]).not.toHaveProperty('matrix');
    expect(upgradeSceneV7(raw)).toEqual(parsed);
  });

  it('v7 с matrix, texture или token.groupId даёт null', () => {
    expect(
      normalizeSceneRecord(rawV7([testPath({ matrix: ROTATE_90 })])),
    ).toBeNull();
    expect(normalizeSceneRecord(rawV7([], { texture: 'soft' }))).toBeNull();
    expect(
      normalizeSceneRecord(rawV7([testLabel({ matrix: [1, 0, 0, 1, 0, 0] })])),
    ).toBeNull();
    expect(upgradeSceneV7(rawV7([], { texture: 'off' }))).toBeNull();
    expect(
      normalizeSceneRecord(
        rawV7([], { tokens: [testToken({ groupId: GROUP_ID })] }),
      ),
    ).toBeNull();
  });

  it('v6 и v5 поднимаются до v11 с off; v6-путь конвертируется', () => {
    const rawV6Scene = rawV6([v6Path({ groupId: GROUP_ID })], { rev: 3 });
    const fromV6 = normalizeSceneRecord(rawV6Scene)!;
    expect(fromV6).toMatchObject({
      v: 11,
      texture: 'off',
      rev: 3,
      primitives: [{ kind: 'path', fillRule: 'evenodd', groupId: GROUP_ID }],
    });
    expect(fromV6.primitives[0]).not.toHaveProperty('matrix');
    expect(upgradeSceneV6(rawV6Scene)).toEqual(fromV6);

    const rawV5Scene = {
      ...rawV6([v6Path()], { locationId: LOCATION_ID }),
      v: 5,
    };
    const fromV5 = normalizeSceneRecord(rawV5Scene)!;
    expect(fromV5).toMatchObject({
      v: 11,
      texture: 'off',
      locationId: LOCATION_ID,
    });
    expect(upgradeSceneV5(rawV5Scene)).toEqual(fromV5);
  });

  it('v6/v5 с texture, matrix, arc или token.groupId дают null', () => {
    expect(normalizeSceneRecord(rawV6([], { texture: 'soft' }))).toBeNull();
    expect(
      normalizeSceneRecord({ ...rawV6([], { texture: 'off' }), v: 5 }),
    ).toBeNull();
    expect(upgradeSceneV6(rawV6([], { texture: 'off' }))).toBeNull();
    expect(
      upgradeSceneV5({ ...rawV6([], { texture: 'off' }), v: 5 }),
    ).toBeNull();
    expect(normalizeSceneRecord(rawV6([testArc()]))).toBeNull();
    expect(normalizeSceneRecord(rawV6([rectWith(ROTATE_90)]))).toBeNull();
    expect(
      normalizeSceneRecord(
        rawV6([], { tokens: [testToken({ groupId: GROUP_ID })] }),
      ),
    ).toBeNull();
  });
});

describe('границы версий в normalizeSceneRecord', () => {
  it('v11 читается как есть: texture soft/strong и поля не меняются', () => {
    for (const texture of ['off', 'soft', 'strong'] as const) {
      const scene = makeTestScene({ texture, rev: 3 });
      expect(normalizeSceneRecord(scene)).toEqual(scene);
    }
  });

  it('v1–v4 и v12+ дают null; v12 не подменяется на v11', () => {
    const base = makeTestScene({ texture: 'soft' });
    for (const version of [1, 2, 3, 4, 12]) {
      expect(
        normalizeSceneRecord({ ...base, v: version }),
        `v${version}`,
      ).toBeNull();
    }
    // v8/v9 с texture/token.groupId не становятся валидной v11.
    expect(normalizeSceneRecord({ ...base, v: 8 })).toBeNull();
    expect(
      normalizeSceneRecord({
        ...base,
        v: 9,
        tokens: [testToken({ groupId: GROUP_ID })],
      }),
    ).toBeNull();
  });

  it('битые входы не бросают исключение', () => {
    for (const value of [null, undefined, 'oops', 42, [], {}]) {
      expect(normalizeSceneRecord(value)).toBeNull();
    }
  });
});

describe('инварианты v11 при ленивом чтении', () => {
  it('SCENE_SCHEMA_VERSION = 11 и все результаты чтения — v11', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(11);
    const records: SceneRecord[] = [
      normalizeSceneRecord(rawV8())!,
      normalizeSceneRecord(rawV7())!,
      normalizeSceneRecord(rawV6())!,
      normalizeSceneRecord({ ...rawV6(), v: 5 })!,
    ];
    for (const record of records) {
      expect(record.v).toBe(11);
      expect(record.texture).toBe('off');
    }
    // Порталы/родитель/токены из v8 сохраняются, а не теряются при подъёме.
    const located = normalizeSceneRecord(
      rawV8([], {
        locationId: LOCATION_ID,
        portals: [testPortal()],
        tokens: [testToken()],
      }),
    )!;
    expect(located).toMatchObject({
      v: 11,
      texture: 'off',
      locationId: LOCATION_ID,
      portals: [testPortal()],
      tokens: [testToken()],
    });
    expect(located.portals?.[0]).toMatchObject(pt(2, 3));
    // Группа токенов — только v10: подъём старых версий её не выдумывает.
    expect(located.tokens[0]).not.toHaveProperty('groupId');
  });
});
