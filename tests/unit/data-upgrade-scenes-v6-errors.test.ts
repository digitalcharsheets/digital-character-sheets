import { describe, it } from 'vitest';

import { makeSceneV5, makeSceneV6 } from '@tests/support/data-upgrade-fixtures';
import { setupSceneMigrationHarness } from '@tests/support/data-upgrade-harness';
import {
  expectSceneRefused,
  sceneWithV6Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Битые v6-сцены и v5 с полями новее v5: `path` (points/closed/width, лимит
 * 64, holes, `fillRule`/`contours` от v7), `groupId` у примитива/токена.
 * Ошибка — без записи и без `.bak`.
 */

const harness = setupSceneMigrationHarness();

function pathV6(
  points: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'path',
    role: 'decor',
    opacity: 1,
    points,
    closed: false,
    ...overrides,
  };
}

describe('v6: path, 64 опорные точки и groupId', () => {
  const twoPoints = [
    { x: 1, y: 1 },
    { x: 3, y: 2 },
  ];
  const sixtyFive = Array.from({ length: 65 }, (_, index) => ({
    x: 1 + (index % 16) * 0.5,
    y: 1 + Math.floor(index / 16),
  }));

  it.each([
    ['одна точка', pathV6([{ x: 1, y: 1 }]), 'points вне диапазона'],
    [
      'замкнутый с width',
      pathV6(
        [
          { x: 1, y: 1 },
          { x: 3, y: 1 },
          { x: 3, y: 3 },
        ],
        { closed: true, width: 0.4 },
      ),
      'width недопустим у closed path',
    ],
    [
      'closed не булев',
      pathV6(twoPoints, { closed: 'yes' }),
      'path.closed должен быть булевым',
    ],
    [
      'точка вне сетки',
      pathV6([
        { x: 1, y: 1 },
        { x: 30, y: 2 },
      ]),
      'точка вне сетки',
    ],
    [
      'fillRule у v6 path',
      pathV6(twoPoints, { fillRule: 'evenodd' }),
      'fillRule не поддерживается у path v6',
    ],
    [
      'holes',
      pathV6(twoPoints, { holes: [[{ x: 1, y: 1 }]] }),
      'holes не поддерживаются',
    ],
    ['width 99', pathV6(twoPoints, { width: 99 }), 'path.width вне диапазона'],
    [
      'width строка',
      pathV6(twoPoints, { width: '0.4' }),
      'path.width вне диапазона',
    ],
    ['65 открытых точек', pathV6(sixtyFive), 'points вне диапазона'],
    [
      '65 замкнутых точек',
      pathV6(sixtyFive, { closed: true }),
      'points вне диапазона',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'v6 path (%s) — ошибка «сцена v6 невалидна»',
    (_label, primitive, expected) => {
      expectSceneRefused(harness, sceneWithV6Primitives([primitive]), expected);
    },
  );

  it('v6: битый groupId примитива и groupId у токена — ошибка', () => {
    const badGroupPrimitive = {
      ...(makeSceneV6().primitives as Array<Record<string, unknown>>)[0],
      groupId: 'bad',
    };
    expectSceneRefused(
      harness,
      sceneWithV6Primitives([badGroupPrimitive]),
      'groupId невалиден',
    );
    const badGroupToken = {
      ...(makeSceneV6().tokens as Array<Record<string, unknown>>)[0],
      groupId: 'grp_0000000001',
    };
    expectSceneRefused(
      harness,
      { ...makeSceneV6(), tokens: [badGroupToken] },
      'groupId допустим только у примитивов',
    );
  });

  it('v5 с path или groupId — поля новее v5 недопустимы', () => {
    expectSceneRefused(
      harness,
      {
        ...makeSceneV5(),
        primitives: [
          pathV6([
            { x: 1, y: 1 },
            { x: 3, y: 2 },
          ]),
        ],
      },
      'сцена v5 невалидна: primitive #1: kind геометрии не поддерживается',
    );
    expectSceneRefused(
      harness,
      {
        ...makeSceneV5(),
        primitives: [
          {
            ...(makeSceneV5().primitives as Array<Record<string, unknown>>)[0],
            groupId: 'grp_0000000001',
          },
        ],
      },
      'сцена v5 невалидна: primitive #1: groupId не поддерживается',
    );
  });
});
