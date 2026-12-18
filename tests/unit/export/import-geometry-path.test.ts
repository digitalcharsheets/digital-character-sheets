import { describe, expect, it } from 'vitest';

import {
  parseSceneValue,
  upgradeSceneV6,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import { normalizeImportedGeometry } from '@/lib/transfer/import-geometry';

import {
  expectSceneStrictlyValid,
  SCENE_GROUP_ID as GROUP_ID,
  V6_PATH_ID as PATH_ID,
  V6_PATH_SNAPPED_POINTS,
  v6PathPrimitive,
  v7ArcPrimitive,
  v7PathPrimitive,
} from '@tests/support/import-scenes-helpers';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * Snap-нормализация геометрии при импорте: старые формы (rect/ellipse/
 * polygon/polyline/tokens и v6-path с `points`/`closed`) округляются к 0.5 и
 * клампятся в сетку, как раньше; точная геометрия v7 (`arc` и `path` с
 * `contours` L/C/A) не снапится. После снапа v6-path поднимается до v8
 * (`upgradeSceneV6`) C-контурами и проходит строгий разбор.
 *
 * Сцена v8: при активной `matrix` локальная геометрия не снапится (снап
 * изменил бы мир); off-grid локальная геометрия тогда отклоняется строгим
 * PATCH, а не подгоняется молча. Явная identity — прежний снап.
 */

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0123456789',
    kind: 'rect',
    role: 'floor',
    opacity: 0.8,
    x: 1.3,
    y: 2.2,
    w: 2.7,
    h: 3.1,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function ellipse(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_ABCDEFGHJK',
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 2.75,
    cy: 2.25,
    rx: 0.75,
    ry: 0.75,
    ...overrides,
  } as unknown as ScenePrimitive;
}

/** Снапнутый v6-контент → ленивый апгрейд до v7 (как в import-layout). */
function upgradeV6(primitives: ScenePrimitive[]): ScenePrimitive[] {
  const upgraded = upgradeSceneV6({
    v: 6,
    id: 'sc_AAAAAAAAAA',
    name: 'Импорт',
    grid: GRID,
    background: 'stone-dark',
    primitives,
    tokens: [],
    visibleToPlayers: false,
    rev: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  });
  expect(upgraded, 'v6-сцена должна подняться до v8').not.toBeNull();
  return upgraded!.primitives;
}

function pathOf(primitives: ScenePrimitive[]): ScenePathPrimitive {
  const found = primitives.find(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
  expect(found, 'path в результате').toBeDefined();
  return found!;
}

describe('v6 path → v8: anchors снапятся, форма и поля сохраняются', () => {
  it('открытая кривая: anchors к 0.5, width/groupId/стиль на месте, C-контур', () => {
    const source = v6PathPrimitive({
      width: 0.4,
      groupId: GROUP_ID,
      dash: true,
      dashSpacing: 2.5,
      label: 'Стена',
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toMatchObject({
      id: PATH_ID,
      kind: 'path',
      role: 'wall',
      opacity: 0.8,
      closed: false,
      width: 0.4,
      groupId: GROUP_ID,
      dash: true,
      dashSpacing: 2.5,
      label: 'Стена',
      points: V6_PATH_SNAPPED_POINTS,
    });
    // До апгрейда v6-форма не проходит strict v8 — её поднимает upgradeSceneV6.
    const upgraded = upgradeV6(primitives);
    const path = pathOf(upgraded);
    expect(path).toMatchObject({
      fillRule: 'evenodd',
      width: 0.4,
      groupId: GROUP_ID,
      label: 'Стена',
    });
    expect(path.contours).toHaveLength(1);
    expect(path.contours[0]).toMatchObject({
      closed: false,
      start: V6_PATH_SNAPPED_POINTS[0],
    });
    expect(path.contours[0].segments).toHaveLength(2);
    expect(path.contours[0].segments.map((s) => s.type)).toEqual(['C', 'C']);
    expect(path.contours[0].segments[1]).toMatchObject(
      V6_PATH_SNAPPED_POINTS[2],
    );
    expectSceneStrictlyValid(upgraded);
  });

  it('замкнутая кривая: точка вне сетки клампится, width не появляется, n C-сегментов', () => {
    const source = v6PathPrimitive({
      closed: true,
      groupId: GROUP_ID,
      points: [
        { x: -1, y: 20 },
        { x: 25, y: -2 },
        { x: 10.4, y: 8.2 },
      ],
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toMatchObject({
      kind: 'path',
      closed: true,
      groupId: GROUP_ID,
      points: [
        { x: 0, y: 16 },
        { x: 24, y: 0 },
        { x: 10.5, y: 8 },
      ],
    });
    expect(primitives[0]).not.toHaveProperty('width');
    const upgraded = upgradeV6(primitives);
    const path = pathOf(upgraded);
    expect(path.contours[0].closed).toBe(true);
    // Закрытый v6-path из n anchors даёт n C-сегментов; последний возвращается в start.
    expect(path.contours[0].segments).toHaveLength(3);
    expect(path.contours[0].segments.map((s) => s.type)).toEqual([
      'C',
      'C',
      'C',
    ]);
    expect(path.contours[0].segments[2]).toMatchObject({ x: 0, y: 16 });
    expect(path).not.toHaveProperty('width');
    expectSceneStrictlyValid(upgraded);
  });

  it('не теряет v6-path среди остальных примитивов и идемпотентен', () => {
    const path = v6PathPrimitive({ width: 0.24, groupId: GROUP_ID });
    const others = [rect({ x: 1.3, y: 2.2 }), ellipse({ cx: 2.75, cy: 2.25 })];
    const once = normalizeImportedGeometry(GRID, [...others, path], []);
    expect(once.primitives).toHaveLength(3);
    expect(once.primitives[2]).toMatchObject({
      kind: 'path',
      width: 0.24,
      groupId: GROUP_ID,
    });
    const twice = normalizeImportedGeometry(GRID, once.primitives, []);
    expect(twice).toEqual(once);
    expectSceneStrictlyValid(upgradeV6(once.primitives));
  });
});

describe('v7–v8: arc, path с contours и matrix не снапятся', () => {
  it('off-grid arc и path L/C/A сохраняются без изменений и проходят strict v8', () => {
    const source = [v7ArcPrimitive({ dashSpacing: 2.5 }), v7PathPrimitive()];
    const { primitives } = normalizeImportedGeometry(GRID, source, []);
    expect(primitives).toEqual(source);
    expectSceneStrictlyValid(primitives);

    // Идемпотентно: повторная нормализация ничего не двигает.
    expect(normalizeImportedGeometry(GRID, primitives, [])).toEqual({
      primitives,
      tokens: [],
    });
  });

  it('в смеси старых и новых форм снапятся только старые', () => {
    const v6 = v6PathPrimitive({ width: 0.24, groupId: GROUP_ID });
    const source = [
      rect({ x: 1.3, y: 2.2 }),
      v7ArcPrimitive({ dashSpacing: 2.5 }),
      v6,
      v7PathPrimitive(),
    ];
    const tokens: SceneToken[] = [
      {
        id: 'tk_0000000001',
        kind: 'npc',
        label: 'Страж',
        x: 1.3,
        y: 2.8,
        size: 2,
        visible: true,
        showHp: false,
      },
    ];
    const { primitives, tokens: snappedTokens } = normalizeImportedGeometry(
      GRID,
      source,
      tokens,
    );
    expect(primitives[0]).toMatchObject({ kind: 'rect', x: 1.5, y: 2 });
    expect(primitives[1]).toEqual(source[1]);
    expect(primitives[2]).toMatchObject({ points: V6_PATH_SNAPPED_POINTS });
    expect(primitives[3]).toEqual(source[3]);
    expect(snappedTokens[0]).toMatchObject({ x: 1.5, y: 3 });

    // v7-часть уже строго валидна; v6-часть валидна после снапа и апгрейда.
    expectSceneStrictlyValid([primitives[1], primitives[3]]);
    expectSceneStrictlyValid(upgradeV6([primitives[0], primitives[2]]));
  });
});

describe('v8 matrix: локальная геометрия не снапится, мир не меняется', () => {
  const ROTATION = [0, 1, -1, 0, 12.5, -1.5];

  it('rect с matrix и on-grid локальной геометрией сохраняется и strict-валиден', () => {
    const source = rect({
      x: 12.5,
      y: 2,
      w: 3,
      h: 2,
      matrix: ROTATION,
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toEqual(source);
    expectSceneStrictlyValid(primitives);
    // Идемпотентно: повторный проход ничего не меняет.
    expect(normalizeImportedGeometry(GRID, primitives, [])).toEqual({
      primitives,
      tokens: [],
    });
  });

  it('rect с matrix и off-grid локальной геометрией не снапится — strict отклоняет', () => {
    const source = rect({ x: 1.3, y: 2.2, w: 2.7, h: 3.1, matrix: ROTATION });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    // Никакого тихого снапа к 1.5/2/2.5/3: локаль и матрица как в файле.
    expect(primitives[0]).toEqual(source);
    expect(primitives[0]).toMatchObject({ x: 1.3, y: 2.2, w: 2.7, h: 3.1 });
    // Строгий v8 не ослабляет локальную сетку 0.5 под матрицей — импорт
    // получит понятную ошибку scene_restore_failed, а не искажённый мир.
    expect(() =>
      parseSceneValue(makeTestScene({ primitives }), null, true),
    ).toThrow();
  });

  it('label с matrix: позиция не снапится; identity и отсутствие matrix — прежний снап', () => {
    const label = (overrides: Record<string, unknown> = {}) =>
      ({
        id: 'sp_0000000003',
        kind: 'label',
        x: 3.3,
        y: 5.6,
        text: 'Вход',
        opacity: 1,
        ...overrides,
      }) as unknown as ScenePrimitive;

    const withMatrix = label({ matrix: ROTATION });
    expect(
      normalizeImportedGeometry(GRID, [withMatrix], []).primitives[0],
    ).toEqual(withMatrix);

    const withIdentity = label({ matrix: [1, 0, 0, 1, 0, 0] });
    expect(
      normalizeImportedGeometry(GRID, [withIdentity], []).primitives[0],
    ).toMatchObject({ x: 3.5, y: 5.5, matrix: [1, 0, 0, 1, 0, 0] });

    const withoutMatrix = label();
    expect(
      normalizeImportedGeometry(GRID, [withoutMatrix], []).primitives[0],
    ).toMatchObject({ x: 3.5, y: 5.5 });
  });

  it('arc и path с matrix: точная геометрия и матрица сохраняются, strict-валидно', () => {
    const source = [
      v7ArcPrimitive({ matrix: [0.8, 0.6, -0.6, 0.8, 2, 1] }),
      v7PathPrimitive({ matrix: [1, 0.25, 0, 1, 0, 0] }),
    ];
    const { primitives } = normalizeImportedGeometry(GRID, source, []);
    expect(primitives).toEqual(source);
    expectSceneStrictlyValid(primitives);
  });
});
