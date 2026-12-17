import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  scenePointCount,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Схема v6: `path` (кривая Безье) и `groupId` на примитивах. Здесь строгий
 * разбор записи/патча: лимиты и сетка точек, `closed`/`width`, формат группы,
 * запрет группы у токенов и учёт опорных точек кривой в общем бюджете.
 * Мягкое чтение v5 проверяется в `scene-v5-validation.test.ts`.
 */

const PATH_ID = 'sp_0123456789';
const GROUP_ID = 'grp_0123456789';

function path(overrides: Record<string, unknown> = {}) {
  return {
    id: PATH_ID,
    kind: 'path',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 1, y: 1 },
      { x: 4, y: 2 },
      { x: 7, y: 1 },
    ],
    closed: false,
    ...overrides,
  };
}

function scene(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return makeTestScene(overrides);
}

function withPrimitives(...primitives: unknown[]): SceneRecord {
  return scene({ primitives: primitives as ScenePrimitive[] });
}

function withTokens(...tokens: unknown[]): SceneRecord {
  return scene({ tokens: tokens as SceneToken[] });
}

function label(overrides: Record<string, unknown> = {}) {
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

describe('сцена v6: path — форма и лимиты', () => {
  it('принимает открытую и замкнутую кривую, сохраняя поля', () => {
    const open = parseSceneValue(
      withPrimitives(
        path({ width: 0.5, dash: true, dashSpacing: 3, label: 'Стена' }),
      ),
      null,
      true,
    );
    expect(open.v).toBe(SCENE_SCHEMA_VERSION);
    expect(open.primitives[0]).toEqual({
      id: PATH_ID,
      kind: 'path',
      role: 'wall',
      opacity: 1,
      label: 'Стена',
      points: [
        { x: 1, y: 1 },
        { x: 4, y: 2 },
        { x: 7, y: 1 },
      ],
      closed: false,
      width: 0.5,
      dash: true,
      dashSpacing: 3,
    });

    const closed = parseSceneValue(
      withPrimitives(
        path({
          role: 'water',
          closed: true,
          points: [
            { x: 1, y: 1 },
            { x: 6, y: 1 },
            { x: 4, y: 5 },
          ],
        }),
      ),
      null,
      true,
    );
    expect(closed.primitives[0]).toMatchObject({
      kind: 'path',
      closed: true,
      role: 'water',
    });
    expect(closed.primitives[0]).not.toHaveProperty('width');
    // Неизвестные поля кривой отбрасываются, как у остальных фигур.
    const trimmed = parseSceneValue(
      withPrimitives(path({ extra: 'drop-me', holes: undefined })),
      null,
      true,
    );
    expect(trimmed.primitives[0]).not.toHaveProperty('extra');
  });

  it.each([
    [
      'замкнутая из двух точек',
      {
        closed: true,
        points: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
        ],
      },
      'geometry.points must be 3…64',
    ],
    [
      'открытая из одной точки',
      { closed: false, points: [{ x: 1, y: 1 }] },
      'geometry.points must be 2…64',
    ],
    [
      'больше 64 точек',
      {
        closed: false,
        points: Array.from({ length: 65 }, (_, index) => ({
          x: index % 24,
          y: 0,
        })),
      },
      'geometry.points must be 2…64',
    ],
    ['closed не boolean', { closed: 'yes' }, 'path.closed must be a boolean'],
    [
      'closed отсутствует',
      { closed: undefined },
      'path.closed must be a boolean',
    ],
    [
      'точка вне шага 0.5',
      {
        points: [
          { x: 1.3, y: 1 },
          { x: 4, y: 1 },
        ],
      },
      'point.x must be snapped',
    ],
    [
      'точка вне сетки',
      {
        points: [
          { x: 1, y: 1 },
          { x: 25, y: 1 },
        ],
      },
      'point.x must be snapped',
    ],
    [
      'ширина меньше 0.1',
      { closed: false, width: 0.05 },
      'path.width must be 0.1…2',
    ],
    [
      'ширина больше 2',
      { closed: false, width: 2.5 },
      'path.width must be 0.1…2',
    ],
    [
      'ширина у замкнутой',
      { closed: true, width: 0.4 },
      'width is allowed for open paths only',
    ],
    [
      'дырки у кривой',
      {
        closed: true,
        holes: [
          [
            { x: 1, y: 1 },
            { x: 2, y: 1 },
            { x: 2, y: 2 },
          ],
        ],
      },
      'holes are allowed for polygons only',
    ],
  ])('отклоняет path: %s', (_name, change, message) => {
    expect(() =>
      parseSceneValue(withPrimitives(path(change)), null, true),
    ).toThrow(message);
  });

  it('отклоняет битые точки и в PATCH', () => {
    const grid = makeTestScene().grid;
    expect(() =>
      parseScenePatch({ primitives: [path({ extra: 1 })] }, grid),
    ).not.toThrow();
    expect(() =>
      parseScenePatch(
        {
          primitives: [
            path({
              points: [
                { x: 1, y: 1 },
                { x: 4, y: 1.3 },
              ],
            }),
          ],
        },
        grid,
      ),
    ).toThrow('point.y must be snapped');
    expect(() =>
      parseScenePatch({ primitives: [path({ closed: true })] }, grid),
    ).not.toThrow();
  });

  it('учитывает опорные точки кривой в общем лимите точек сцены', () => {
    const anchors = Array.from({ length: 64 }, (_, index) => ({
      x: index % 24,
      y: Math.floor(index / 24),
    }));
    const paths = Array.from({ length: 10 }, (_, index) =>
      path({
        id: `sp_${String(index + 1).padStart(10, '0')}`,
        points: anchors,
      }),
    );
    expect(() => parseSceneValue(withPrimitives(...paths), null, true)).toThrow(
      `scene.points is longer than ${SCENE_LIMITS.totalPointsPerScene}`,
    );

    // 9×64 + 24 = 600 — ровно предел, проходит.
    const polygon = {
      id: 'sp_ABCDEFGHJK',
      kind: 'polygon',
      role: 'floor',
      opacity: 1,
      points: Array.from({ length: 24 }, (_, index) => ({
        x: index % 24,
        y: 0,
      })),
    };
    const within = withPrimitives(...paths.slice(0, 9), polygon);
    expect(scenePointCount(within)).toBe(SCENE_LIMITS.totalPointsPerScene);
    expect(() => parseSceneValue(within, null, true)).not.toThrow();
  });
});

describe('сцена v6: groupId', () => {
  it('принимает группу у формы, кривой и метки', () => {
    const parsed = parseSceneValue(
      withPrimitives(
        path({ groupId: GROUP_ID }),
        label({ groupId: GROUP_ID }),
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
    // Группа плоская: id — просто поле, отдельного списка групп нет.
    expect(parsed.primitives[0]).toMatchObject({ kind: 'path' });
    expect(parsed.primitives[1]).toMatchObject({
      kind: 'label',
      text: 'Метка',
    });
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
      parseSceneValue(withPrimitives(path({ groupId })), null, true),
    ).toThrow('primitive.groupId is invalid');
    expect(() =>
      parseSceneValue(withPrimitives(label({ groupId })), null, true),
    ).toThrow('primitive.groupId is invalid');
  });

  it('не принимает groupId у токенов — ни в записи, ни в PATCH', () => {
    const token = {
      id: 'tk_0123456789',
      kind: 'enemy',
      label: 'Гоблин',
      x: 1,
      y: 1,
      size: 1,
      visible: true,
      showHp: false,
      groupId: GROUP_ID,
    };
    expect(() => parseSceneValue(withTokens(token), null, true)).toThrow(
      'groupId is not allowed for tokens',
    );
    expect(() =>
      parseScenePatch({ tokens: [token] }, makeTestScene().grid),
    ).toThrow('groupId is not allowed for tokens');
  });

  it('принимает groupId в PATCH и в мягком чтении v6', () => {
    const grid = makeTestScene().grid;
    const patch = parseScenePatch(
      {
        primitives: [path({ groupId: GROUP_ID }), label({ groupId: GROUP_ID })],
      },
      grid,
    );
    expect(patch.primitives?.map((primitive) => primitive.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
    ]);
    expect(
      normalizeSceneRecord(withPrimitives(path({ groupId: GROUP_ID })))
        ?.primitives[0],
    ).toMatchObject({ kind: 'path', groupId: GROUP_ID });
  });
});

describe('сцена v6: версия в PATCH и строгом разборе', () => {
  it('PATCH без v и с v:6 принимается, с v:5 — отклоняется', () => {
    const grid = makeTestScene().grid;
    expect(parseScenePatch({ name: 'Зал' }, grid)).toEqual({ name: 'Зал' });
    expect(parseScenePatch({ v: 6, name: 'Зал' }, grid)).toEqual({
      name: 'Зал',
    });
    expect(() => parseScenePatch({ v: 5, name: 'Зал' }, grid)).toThrow(
      'scene version is not supported',
    );
  });

  it('строгий разбор принимает только v6', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(6);
    expect(() =>
      parseSceneValue({ ...makeTestScene(), v: 5 }, null, true),
    ).toThrow('scene version is not supported');
    expect(() =>
      parseSceneValue({ ...makeTestScene(), v: 7 }, null, true),
    ).toThrow('scene version is not supported');
  });
});
