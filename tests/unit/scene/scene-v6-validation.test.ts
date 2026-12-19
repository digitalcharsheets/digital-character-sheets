import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  upgradeSceneV6,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  GROUP_ID,
  line,
  LOCATION_ID,
  openContour,
  PATH_ID,
  pt,
  rawV6,
  testInitiative,
  testLabel,
  testPathWith,
  testPortal,
  testToken,
  TOKEN_ID,
  v6Path,
  withPrimitives,
  withTokens,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Миграция v6 → v10: v6-путь (`points`/`closed`) становится одним контуром
 * C-сегментов Catmull-Rom 1/6 без потери формы; остальные примитивы, группы,
 * порталы, токены, инициатива и поля записи сохраняются, `matrix` не
 * появляется, `texture` получает `off`, `token.groupId` в v6 не существует.
 * Строгий разбор v10, ленивое чтение v9/v8/v7 и бюджет — в
 * `scene-v9-validation.test.ts`, `scene-v10-token-groups.test.ts`,
 * `scene-v8-*.test.ts` и `scene-v7-*.test.ts`; здесь подробности формы,
 * групп и границ v6-пути.
 */

/** Минимальный v7-путь для проверок групп: один открытый L-сегмент. */
const v7Path = (overrides: Record<string, unknown> = {}) =>
  testPathWith(openContour([line(4, 2)]), overrides);

describe('v6 → v10: конверсия path', () => {
  it('open: n−1 C-сегментов по формуле Catmull-Rom 1/6, width и стиль целы', () => {
    const parsed = normalizeSceneRecord(
      rawV6([
        v6Path({
          width: 0.5,
          dash: true,
          dashSpacing: 3,
          label: 'Стена',
          groupId: GROUP_ID,
          extra: 'drop-me',
        }),
      ]),
    )!;
    expect(parsed.v).toBe(10);
    expect(parsed).not.toHaveProperty('matrix');
    const migrated = parsed.primitives[0] as ScenePathPrimitive;
    expect(migrated).toMatchObject({
      id: PATH_ID,
      kind: 'path',
      role: 'wall',
      fillRule: 'evenodd',
      width: 0.5,
      dash: true,
      dashSpacing: 3,
      label: 'Стена',
      groupId: GROUP_ID,
    });
    expect(migrated).not.toHaveProperty('matrix');
    expect(migrated).not.toHaveProperty('points');
    expect(migrated).not.toHaveProperty('closed');
    expect(migrated).not.toHaveProperty('extra');
    const [contour] = migrated.contours;
    expect(contour.closed).toBe(false);
    expect(contour.start).toEqual(pt(1, 1));
    expect(contour.segments).toHaveLength(2);
    // P0 дублирует P1 на старте, P3 дублирует Pn на конце:
    // c1 = P1 + (P2 − P0)/6, c2 = P2 − (P3 − P1)/6.
    const [first, second] = contour.segments;
    if (first.type !== 'C' || second.type !== 'C') {
      throw new Error('expected C segments');
    }
    expect(first.c1x).toBeCloseTo(1.5, 12);
    expect(first.c1y).toBeCloseTo(7 / 6, 12);
    expect(first.c2x).toBeCloseTo(3, 12);
    expect(first.c2y).toBeCloseTo(2, 12);
    expect([first.x, first.y]).toEqual([4, 2]);
    expect(second.c1x).toBeCloseTo(5, 12);
    expect(second.c1y).toBeCloseTo(2, 12);
    expect(second.c2x).toBeCloseTo(6.5, 12);
    expect(second.c2y).toBeCloseTo(7 / 6, 12);
    expect([second.x, second.y]).toEqual([7, 1]);
  });

  it('closed: n C-сегментов, соседи по кругу, последний конец = start', () => {
    const points = [pt(1, 1), pt(4, 2), pt(7, 1), pt(9, 3)];
    const parsed = normalizeSceneRecord(
      rawV6([v6Path({ points, closed: true })]),
    )!;
    const migrated = parsed.primitives[0] as ScenePathPrimitive;
    expect(migrated).not.toHaveProperty('width');
    const [contour] = migrated.contours;
    expect(contour.closed).toBe(true);
    expect(contour.start).toEqual(points[0]);
    expect(contour.segments).toHaveLength(4);
    expect(contour.segments[3]).toMatchObject(pt(1, 1));
    const first = contour.segments[0];
    if (first.type !== 'C') throw new Error('expected C segment');
    // Соседи по кругу: P0 = последняя точка, P3 = вторая.
    expect(first.c1x).toBeCloseTo(1 + (4 - 9) / 6, 12);
    expect(first.c1y).toBeCloseTo(1 + (2 - 3) / 6, 12);
    expect(first.c2x).toBeCloseTo(4 - (7 - 1) / 6, 12);
    expect(first.c2y).toBeCloseTo(2 - (1 - 1) / 6, 12);
  });

  it('остальные примитивы переносятся без изменений', () => {
    const rect = {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'floor',
      x: 1,
      y: 1,
      w: 2,
      h: 2,
    };
    const ellipse = {
      id: 'sp_0000000002',
      kind: 'ellipse',
      role: 'water',
      cx: 8,
      cy: 6,
      rx: 2.5,
      ry: 1.5,
    };
    const polygon = {
      id: 'sp_0000000003',
      kind: 'polygon',
      role: 'floor',
      points: [pt(1, 1), pt(4, 1), pt(4, 4)],
    };
    const polyline = {
      id: 'sp_0000000004',
      kind: 'polyline',
      role: 'wall',
      points: [pt(1, 1), pt(4, 4)],
      width: 0.4,
    };
    const parsed = normalizeSceneRecord(
      rawV6([rect, ellipse, polygon, polyline, testLabel()]),
    )!;
    expect(parsed.v).toBe(10);
    expect(parsed.primitives).toMatchObject([
      rect,
      ellipse,
      polygon,
      polyline,
      testLabel(),
    ]);
  });

  it.each([
    [
      '65 опорных точек',
      { points: Array.from({ length: 65 }, (_, i) => pt(i % 24, 0)) },
    ],
    ['одна опорная точка', { points: [pt(1, 1)] }],
    ['замкнутый из двух точек', { points: [pt(1, 1), pt(4, 1)], closed: true }],
    ['closed + width', { closed: true, width: 0.4 }],
    [
      'contours в v6',
      {
        points: undefined,
        closed: undefined,
        contours: [],
        fillRule: 'evenodd',
      },
    ],
    ['без closed', { closed: undefined }],
  ])('отклоняет v6-путь: %s', (_name, change) => {
    expect(normalizeSceneRecord(rawV6([v6Path(change)]))).toBeNull();
    expect(upgradeSceneV6(rawV6([v6Path(change)]))).toBeNull();
  });

  it('upgradeSceneV6 принимает только v6 и идемпотентен', () => {
    expect(upgradeSceneV6(rawV6())).toMatchObject({ v: 10, texture: 'off' });
    expect(upgradeSceneV6(makeTestScene())).toBeNull();
    expect(upgradeSceneV6({ ...rawV6(), v: 5 })).toBeNull();
    expect(upgradeSceneV6(null)).toBeNull();
    const upgraded = upgradeSceneV6(rawV6([v6Path()]))!;
    expect(upgradeSceneV6(upgraded)).toBeNull();
  });
});

describe('v10: groupId (поле v7)', () => {
  it('принимает группу у формы, v7-пути и метки', () => {
    const parsed = parseSceneValue(
      withPrimitives(
        v7Path({ groupId: GROUP_ID }),
        testLabel({ groupId: GROUP_ID }),
        {
          id: 'sp_BBBBBBBBBB',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          groupId: 'grp_AAAAAAAAAA',
        },
      ),
      null,
      true,
    );
    expect(parsed.primitives.map((primitive) => primitive.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
      'grp_AAAAAAAAAA',
    ]);
    expect(parsed.primitives[0]).toMatchObject({ kind: 'path' });
    expect(parsed.primitives[1]).toMatchObject({ kind: 'label' });
  });

  it.each([
    'grp_bad',
    'grp_012345678',
    'grp_01234567890',
    'grp_012345678i',
    '0123456789',
    'sp_0123456789',
    'grp_0123456789 ',
  ])('отклоняет невалидный groupId: %s', (groupId) => {
    expect(() =>
      parseSceneValue(withPrimitives(v7Path({ groupId })), null, true),
    ).toThrow('primitive.groupId is invalid');
    expect(() =>
      parseSceneValue(withPrimitives(testLabel({ groupId })), null, true),
    ).toThrow('primitive.groupId is invalid');
  });

  it('groupId токена: формат проверяется в записи и PATCH, валидный принимается', () => {
    const valid = testToken({ groupId: GROUP_ID });
    expect(
      parseSceneValue(withTokens(valid), null, true).tokens[0].groupId,
    ).toBe(GROUP_ID);
    expect(
      parseScenePatch({ tokens: [valid] }, makeTestScene().grid).tokens?.[0]
        .groupId,
    ).toBe(GROUP_ID);
    for (const groupId of ['grp_bad', GROUP_ID.replace('grp_', ''), 42]) {
      const token = testToken({ groupId });
      expect(() => parseSceneValue(withTokens(token), null, true)).toThrow(
        'token.groupId is invalid',
      );
      expect(() =>
        parseScenePatch({ tokens: [token] }, makeTestScene().grid),
      ).toThrow('token.groupId is invalid');
    }
  });

  it('принимает groupId в PATCH и сохраняет при ленивом чтении v6', () => {
    const grid = makeTestScene().grid;
    const patch = parseScenePatch(
      {
        primitives: [
          v7Path({ groupId: GROUP_ID }),
          testLabel({ groupId: GROUP_ID }),
        ],
      },
      grid,
    );
    expect(patch.primitives?.map((primitive) => primitive.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
    ]);
    expect(
      normalizeSceneRecord(
        rawV6([
          v6Path({ groupId: GROUP_ID }),
          testLabel({ groupId: GROUP_ID }),
        ]),
      )?.primitives.map((primitive) => primitive.groupId),
    ).toEqual([GROUP_ID, GROUP_ID]);
  });
});

describe('v6 → v10: сохранность полей сцены', () => {
  it('порталы, токены, инициатива, родитель, rev, даты и фон целы', () => {
    const portal = testPortal();
    const token = testToken();
    const initiative = testInitiative(2, TOKEN_ID, 15);
    const parsed = normalizeSceneRecord(
      rawV6([v6Path({ groupId: GROUP_ID })], {
        background: 'paper',
        locationId: LOCATION_ID,
        portals: [portal],
        tokens: [token],
        initiative,
        visibleToPlayers: true,
        rev: 3,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-02T00:00:00.000Z',
      }),
    );
    expect(parsed).toMatchObject({
      v: 10,
      texture: 'off',
      id: 'sc_AAAAAAAAAA',
      background: 'paper',
      locationId: LOCATION_ID,
      visibleToPlayers: true,
      rev: 3,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(parsed).not.toHaveProperty('chapterId');
    expect(parsed!.portals).toEqual([portal]);
    expect(parsed!.tokens).toEqual([token]);
    expect(parsed!.initiative).toEqual(initiative);
    expect(parsed!.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      groupId: GROUP_ID,
    });
  });

  it('v6 с off-grid legacy-геометрией читается, но остаётся v10-записью', () => {
    const legacy = rawV6([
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
    const parsed = normalizeSceneRecord(legacy)!;
    expect(parsed.v).toBe(10);
    expect(parsed.primitives[0]).toMatchObject({ x: 1.3 });
  });
});
