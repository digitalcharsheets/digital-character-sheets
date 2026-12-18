import { expect } from 'vitest';

import {
  DEFAULT_TEXTURE,
  SCENE_SCHEMA_VERSION,
  type SceneGrid,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

/**
 * Общая сцена для unit-тестов редактора и булевых операций: без fs и без
 * фронтенда, чтобы фабрику не копировали два набора тестов.
 */
export const TEST_SCENE_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

export function makeTestScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return {
    v: SCENE_SCHEMA_VERSION,
    id: 'sc_AAAAAAAAAA',
    name: 'Тест',
    grid: TEST_SCENE_GRID,
    background: 'stone-dark',
    // Фактура по умолчанию — `off`; тест, которому нужен `soft`/`strong`,
    // передаёт её в overrides.
    texture: DEFAULT_TEXTURE,
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    rev: 1,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

function inGrid(point: ScenePoint, grid: SceneGrid): boolean {
  return (
    point.x >= 0 && point.x <= grid.cols && point.y >= 0 && point.y <= grid.rows
  );
}

const isHalf = (value: number) => Number.isInteger(value * 2);

function expectHalfPoint(point: ScenePoint, grid: SceneGrid, what: string) {
  expect(isHalf(point.x), `${what}.x = ${point.x}`).toBe(true);
  expect(isHalf(point.y), `${what}.y = ${point.y}`).toBe(true);
  expect(inGrid(point, grid), `${what} вне сетки`).toBe(true);
}

/**
 * Геометрия примитива для фикстур, снятых на шаге 0.5: rect/ellipse/
 * polygon/polyline и метки обязаны лежать на половине клетки; точные
 * `arc`/`path` проверяются только на пределы сетки — полный эллипс дуги и
 * концы контуров (контрольные точки `C` могут выходить за край по запасу
 * Catmull-Rom). Общий помощник, чтобы арена и visual-сиды не расходились.
 */
export function expectPrimitiveOnHalfGrid(
  primitive: ScenePrimitive,
  grid: SceneGrid,
): void {
  if (primitive.kind === 'label') {
    expectHalfPoint(primitive, grid, primitive.id);
    return;
  }
  if (primitive.kind === 'rect') {
    for (const field of ['x', 'y', 'w', 'h'] as const) {
      expect(
        isHalf(primitive[field]),
        `${primitive.id}.${field} = ${primitive[field]}`,
      ).toBe(true);
    }
    expect(primitive.w, `${primitive.id}.w`).toBeGreaterThanOrEqual(0.5);
    expect(primitive.h, `${primitive.id}.h`).toBeGreaterThanOrEqual(0.5);
    expect(
      inGrid(primitive, grid) &&
        inGrid(
          { x: primitive.x + primitive.w, y: primitive.y + primitive.h },
          grid,
        ),
      `${primitive.id}: прямоугольник вне сетки`,
    ).toBe(true);
    return;
  }
  if (primitive.kind === 'ellipse' || primitive.kind === 'arc') {
    const low = {
      x: primitive.cx - primitive.rx,
      y: primitive.cy - primitive.ry,
    };
    const high = {
      x: primitive.cx + primitive.rx,
      y: primitive.cy + primitive.ry,
    };
    if (primitive.kind === 'ellipse') {
      // Углы рамки эллипса — на сетке 0.5; четвертные rx/ry допустимы.
      for (const value of [low.x, high.x, low.y, high.y]) {
        expect(isHalf(value), `${primitive.id}: угол ${value}`).toBe(true);
      }
    } else {
      expect(
        primitive.rx > 0 && primitive.ry > 0,
        `${primitive.id}: радиусы дуги`,
      ).toBe(true);
    }
    expect(
      inGrid(low, grid) && inGrid(high, grid),
      `${primitive.id}: рамка вне сетки`,
    ).toBe(true);
    return;
  }
  if (primitive.kind === 'path') {
    const points = primitive.contours.flatMap(({ start, segments }) => [
      start,
      ...segments.map(({ x, y }) => ({ x, y })),
    ]);
    expect(
      points.every((point) => inGrid(point, grid)),
      `${primitive.id}: концы контуров вне сетки`,
    ).toBe(true);
    return;
  }
  // polygon/polyline: точки и, у polygon, дырки — на сетке 0.5.
  primitive.points.forEach((point, index) =>
    expectHalfPoint(point, grid, `${primitive.id}.points[${index}]`),
  );
  if (primitive.kind === 'polygon' && primitive.holes) {
    primitive.holes.forEach((ring, holeIndex) =>
      ring.forEach((point, index) =>
        expectHalfPoint(
          point,
          grid,
          `${primitive.id}.holes[${holeIndex}][${index}]`,
        ),
      ),
    );
  }
}

/** Токен на сетке 0.5: координаты кратны половине клетки и в пределах сетки. */
export function expectTokenOnHalfGrid(
  token: SceneToken,
  grid: SceneGrid,
): void {
  const what = `token ${token.id}`;
  expect(isHalf(token.x), `${what}.x = ${token.x}`).toBe(true);
  expect(isHalf(token.y), `${what}.y = ${token.y}`).toBe(true);
  expect(token.x, `${what}.x вне сетки`).toBeGreaterThanOrEqual(0);
  expect(token.y, `${what}.y вне сетки`).toBeGreaterThanOrEqual(0);
  expect(token.x, `${what}.x вне сетки`).toBeLessThanOrEqual(
    grid.cols - token.size,
  );
  expect(token.y, `${what}.y вне сетки`).toBeLessThanOrEqual(
    grid.rows - token.size,
  );
}
