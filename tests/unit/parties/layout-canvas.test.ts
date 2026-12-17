import { describe, expect, it } from 'vitest';

import {
  findFreePlacement,
  validateSceneLayout,
  type LayoutProblem,
  type LayoutProblemCode,
  type LayoutScene,
  type SceneLayoutInput,
} from '@/lib/parties/layout';

import { chapter, location } from '@tests/support/layout-fixtures';

/**
 * Холст локации в валидаторе раскладки: сцена обязана целиком влезать в
 * `cols`/`rows`, битый холст отсекается, а `findFreePlacement` умеет
 * ограничивать поиск холстом через `area`.
 */

const CH1 = 'ch_AAAAAAAAAA';
const LOC1 = 'loc_AAAAAAAAAA';
const SC1 = 'sc_AAAAAAAAAA';
const SC2 = 'sc_BBBBBBBBBB';

function grid(cols = 4, rows = 4): LayoutScene['grid'] {
  return { cols, rows, unit: 'ft', size: 5 };
}

function scene(o: Partial<LayoutScene> = {}): LayoutScene {
  return { id: SC1, grid: grid(), background: 'stone-dark', ...o };
}

function placedScene(o: Partial<LayoutScene> = {}): LayoutScene {
  return scene({ locationId: LOC1, ...o });
}

const one = (
  o: Partial<LayoutScene> = {},
  x = 0,
  y = 0,
): Partial<SceneLayoutInput> => ({
  locations: [location({ scenes: [{ sceneId: SC1, x, y }] })],
  scenes: [placedScene({ id: SC1, ...o })],
});

const two = (
  a: [number, number],
  b: [number, number],
): Partial<SceneLayoutInput> => ({
  locations: [
    location({
      scenes: [
        { sceneId: SC1, x: a[0], y: a[1] },
        { sceneId: SC2, x: b[0], y: b[1] },
      ],
    }),
  ],
  scenes: [placedScene({ id: SC1 }), placedScene({ id: SC2 })],
});

const check = (input: Partial<SceneLayoutInput>) =>
  validateSceneLayout({
    chapters: [chapter()],
    locations: [],
    scenes: [],
    ...input,
  });

const fails = (
  input: Partial<SceneLayoutInput>,
  code: LayoutProblemCode,
  refs: Partial<LayoutProblem> = {},
) => expect(check(input)).toMatchObject({ ...refs, code });

describe('validateSceneLayout: холст локации', () => {
  it('требует, чтобы сцена целиком влезала в холст', () => {
    // Сцена 4×4 ровно у правого/нижнего края — валидна (стык с холстом).
    expect(check(one({}, 44, 28))).toBeNull();
    // 45 + 4 = 49 > 48 и 29 + 4 = 33 > 32 — выход за холст.
    fails(one({}, 45, 0), 'scene_out_of_canvas', {
      sceneId: SC1,
      locationId: LOC1,
    });
    fails(one({}, 0, 29), 'scene_out_of_canvas', {
      sceneId: SC1,
      locationId: LOC1,
    });
    // Минимальный холст 8×8: та же сцена 4×4 влезает только до x=4/y=4.
    const tiny = (x: number, y: number) => ({
      locations: [
        location({
          cols: 8,
          rows: 8,
          scenes: [{ sceneId: SC1, x, y }],
        }),
      ],
      scenes: [placedScene({ id: SC1 })],
    });
    expect(check(tiny(4, 4))).toBeNull();
    fails(tiny(5, 0), 'scene_out_of_canvas', {
      sceneId: SC1,
      locationId: LOC1,
    });
    fails(tiny(0, 5), 'scene_out_of_canvas', {
      sceneId: SC1,
      locationId: LOC1,
    });
    // Две сцены 4×4 в холсте 8×8: вторая в (4,0) влезает, в (5,0) — нет.
    expect(check(two([0, 0], [4, 0]))).toBeNull();
    fails(
      {
        locations: [
          location({
            cols: 8,
            rows: 8,
            scenes: [
              { sceneId: SC1, x: 0, y: 0 },
              { sceneId: SC2, x: 5, y: 0 },
            ],
          }),
        ],
        scenes: [placedScene({ id: SC1 }), placedScene({ id: SC2 })],
      },
      'scene_out_of_canvas',
      { sceneId: SC2, locationId: LOC1 },
    );
  });

  it('выход за холст проверяется раньше пересечения', () => {
    // Обе сцены стоят в одной точке и обе вне холста 8×8: код — про холст.
    fails(
      {
        locations: [
          location({
            cols: 8,
            rows: 8,
            scenes: [
              { sceneId: SC1, x: 5, y: 0 },
              { sceneId: SC2, x: 5, y: 0 },
            ],
          }),
        ],
        scenes: [placedScene({ id: SC1 }), placedScene({ id: SC2 })],
      },
      'scene_out_of_canvas',
      { sceneId: SC1, locationId: LOC1 },
    );
  });

  it('ловит невалидный холст локации', () => {
    for (const canvas of [
      { cols: 7, rows: 32 },
      { cols: 48, rows: 481 },
      { cols: 48.5, rows: 32 },
      { cols: 0, rows: 0 },
    ]) {
      fails({ locations: [location(canvas)] }, 'invalid_canvas', {
        locationId: LOC1,
      });
    }
  });

  it('раскладка сцены вне локации холстом не ограничена', () => {
    // Одиночная сцена в главе может быть больше любого холста локации.
    expect(
      check({
        scenes: [scene({ id: SC1, chapterId: CH1, grid: grid(24, 24) })],
      }),
    ).toBeNull();
  });
});

describe('findFreePlacement: area = холст локации', () => {
  it('ищет место только внутри холста', () => {
    const loc = location({
      cols: 8,
      rows: 8,
      scenes: [{ sceneId: SC1, x: 0, y: 0 }],
    });
    const area = { cols: loc.cols, rows: loc.rows };
    // В холсте 8×8 после сцены 4×4 в (0,0) остаётся (4,0) или (0,4).
    expect(findFreePlacement(loc, [scene()], grid(), area)).toEqual({
      x: 4,
      y: 0,
    });
    // Сцена 8×8 в холст 8×8 не влезает вместе с уже стоящей.
    expect(findFreePlacement(loc, [scene()], grid(8, 8), area)).toBeNull();
    // Без area верхней границы нет: 8×8 помещается уже в (4,0) — справа от
    // занятой сцены, выходя за пределы холста локации.
    expect(findFreePlacement(loc, [scene()], grid(8, 8))).toEqual({
      x: 4,
      y: 0,
    });
  });
});
