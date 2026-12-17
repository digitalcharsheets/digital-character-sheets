import { describe, it } from 'vitest';

import { makeSceneV7 } from '@tests/support/data-upgrade-fixtures';
import { setupSceneMigrationHarness } from '@tests/support/data-upgrade-harness';
import {
  expectSceneRefused,
  sceneWithV7Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Битый v7 `path`: `fillRule`, `contours`/сегменты, L/C/A (конечность, сетка,
 * запас C, полный эллипс A), лимиты 32/256, бюджет 600 и `groupId`.
 * Ошибка — без записи и без `.bak`.
 */

const harness = setupSceneMigrationHarness();

function pathV7(
  overrides: Record<string, unknown> = {},
  contourOverrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'path',
    role: 'decor',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [
      {
        closed: false,
        start: { x: 1, y: 1 },
        segments: [{ type: 'L', x: 3, y: 2 }],
        ...contourOverrides,
      },
    ],
    ...overrides,
  };
}

function pathWithSegments(
  segments: Array<Record<string, unknown>>,
  contourOverrides: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return pathV7(overrides, { segments, ...contourOverrides });
}

describe('v7: path — fillRule, contours, сегменты L/C/A, лимиты и бюджет', () => {
  const allSegments = (
    count: number,
    make: (index: number) => Record<string, unknown>,
  ) => Array.from({ length: count }, (_, index) => make(index));

  it.each([
    [
      'нет fillRule',
      pathWithSegments(
        [{ type: 'L', x: 3, y: 2 }],
        {},
        { fillRule: undefined },
      ),
      "path.fillRule должен быть 'evenodd'",
    ],
    [
      'fillRule nonzero',
      pathWithSegments(
        [{ type: 'L', x: 3, y: 2 }],
        {},
        { fillRule: 'nonzero' },
      ),
      "path.fillRule должен быть 'evenodd'",
    ],
    [
      'v6-форма points/closed',
      {
        ...pathV7(),
        fillRule: 'evenodd',
        contours: undefined,
        points: [
          { x: 1, y: 1 },
          { x: 3, y: 2 },
        ],
        closed: false,
      },
      'v7 path не поддерживает points/closed',
    ],
    [
      'closed поверх contours',
      pathV7({ closed: false }),
      'v7 path не поддерживает points/closed',
    ],
    ['holes', pathV7({ holes: [] }), 'holes не поддерживаются у path'],
    [
      'contours не массив',
      pathV7({ contours: 'oops' }),
      'path.contours не массив',
    ],
    [
      '0 контуров',
      pathV7({ contours: [] }),
      'path.contours вне диапазона 1…32',
    ],
    [
      '33 контура',
      pathV7({
        contours: allSegments(33, () => ({
          closed: false,
          start: { x: 1, y: 1 },
          segments: [{ type: 'L', x: 2, y: 2 }],
        })),
      }),
      'path.contours вне диапазона 1…32',
    ],
    ['пустые segments', pathWithSegments([]), 'нужно не меньше 1'],
    [
      'closed с одним сегментом',
      pathWithSegments([{ type: 'L', x: 2, y: 2 }], { closed: true }),
      'нужно не меньше 2',
    ],
    [
      '257 сегментов',
      pathWithSegments(allSegments(257, () => ({ type: 'L', x: 2, y: 2 }))),
      'больше лимита 256',
    ],
    ['нулевой L', pathWithSegments([{ type: 'L', x: 1, y: 1 }]), 'нулевой L'],
    [
      'L вне сетки',
      pathWithSegments([{ type: 'L', x: 25, y: 2 }]),
      'L.x/y вне сетки',
    ],
    [
      'L NaN',
      pathWithSegments([{ type: 'L', x: Number.NaN, y: 2 }]),
      'L.x/y вне сетки',
    ],
    [
      'C control вне запаса',
      pathWithSegments([
        { type: 'C', c1x: 100, c1y: 2, c2x: 2, c2y: 2, x: 3, y: 2 },
      ]),
      'C контрольные точки вне запаса',
    ],
    [
      'C конец вне сетки',
      pathWithSegments([
        { type: 'C', c1x: 2, c1y: 2, c2x: 2, c2y: 2, x: 25, y: 2 },
      ]),
      'C.x/y вне сетки',
    ],
    [
      'A rx=0',
      pathWithSegments([
        {
          type: 'A',
          rx: 0,
          ry: 1,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 4,
          y: 2,
        },
      ]),
      'A.rx/ry должны быть числами > 0',
    ],
    [
      'A rotation строка',
      pathWithSegments([
        {
          type: 'A',
          rx: 2,
          ry: 1,
          rotation: '10',
          largeArc: false,
          sweep: true,
          x: 4,
          y: 2,
        },
      ]),
      'A.rotation должна быть числом',
    ],
    [
      'A largeArc не булев',
      pathWithSegments([
        {
          type: 'A',
          rx: 2,
          ry: 1,
          rotation: 0,
          largeArc: 1,
          sweep: true,
          x: 4,
          y: 2,
        },
      ]),
      'A.largeArc/sweep должны быть булевыми',
    ],
    [
      'A конец = start',
      pathWithSegments([
        {
          type: 'A',
          rx: 2,
          ry: 1,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 1,
          y: 1,
        },
      ]),
      'нулевой A',
    ],
    [
      'A полный эллипс вне сетки',
      pathWithSegments(
        [
          {
            type: 'A',
            rx: 6,
            ry: 6,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 22,
            y: 15,
          },
        ],
        { start: { x: 20, y: 14 } },
      ),
      'полный эллипс A выходит за сетку',
    ],
    [
      'неизвестный тип сегмента',
      pathWithSegments([{ type: 'Q', x: 3, y: 2 }]),
      'type не поддерживается',
    ],
    [
      'width 0',
      pathWithSegments([{ type: 'L', x: 3, y: 2 }], {}, { width: 0 }),
      'path.width вне диапазона',
    ],
    [
      'start вне сетки',
      pathWithSegments([{ type: 'L', x: 3, y: 2 }], { start: { x: 25, y: 1 } }),
      'start вне сетки',
    ],
    [
      'closed не булев',
      pathWithSegments([{ type: 'L', x: 3, y: 2 }], { closed: 'yes' }),
      'closed должен быть булевым',
    ],
    [
      'segments не массив',
      pathV7({}, { segments: 'oops' }),
      'segments не массив',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'v7 path (%s) — ошибка «сцена v7 невалидна»',
    (_label, primitive, expected) => {
      expectSceneRefused(harness, sceneWithV7Primitives([primitive]), expected);
    },
  );

  it('v7 path: бюджет 600 — три path по 256 C-сегментов отвергаются', () => {
    const longPath = (id: string) =>
      pathWithSegments(
        allSegments(256, () => ({
          type: 'C',
          c1x: 2,
          c1y: 2,
          c2x: 2,
          c2y: 2,
          x: 2,
          y: 2,
        })),
        {},
        { id },
      );
    expectSceneRefused(
      harness,
      sceneWithV7Primitives([
        longPath('sp_0000000011'),
        longPath('sp_0000000012'),
        longPath('sp_0000000013'),
      ]),
      'суммарное число точек сцены больше лимита',
    );
  });

  it('v7 path: битый groupId и groupId у токена — ошибка', () => {
    expectSceneRefused(
      harness,
      sceneWithV7Primitives([pathV7({ groupId: 'bad' })]),
      'groupId невалиден',
    );
    expectSceneRefused(
      harness,
      {
        ...sceneWithV7Primitives([]),
        tokens: [
          {
            ...(makeSceneV7().tokens as Array<Record<string, unknown>>)[0],
            groupId: 'grp_0000000001',
          },
        ],
      },
      'groupId допустим только у примитивов',
    );
  });
});
