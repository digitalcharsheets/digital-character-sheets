import { describe, expect, it } from 'vitest';

import {
  addToken,
  duplicateTokens,
  findNearestTokenPlacement,
  makeToken,
  moveToken,
  parseScenePatch,
  parseSceneValue,
  tokenFootprintClearsWalls,
  translateSelectionInGrid,
  updateToken,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import {
  makeTestScene as baseScene,
  TEST_SCENE_GRID as GRID,
} from '@tests/support/scene-fixtures';

/**
 * Сетка расстановки токенов 0.25 и стены-препятствия: токен не пересекает
 * полосу стены (0.24) и держит зазор; на полуклетке вплотную к стене не
 * встать, на четверти — можно.
 */

const WALL: ScenePrimitive = {
  id: 'sp_AAAAAAAAAA',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  wallMode: 'line',
  x: 4,
  y: 5,
  w: 4,
  h: 1,
};

function sceneWith(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return baseScene({
    primitives: [WALL],
    tokens: [],
    ...overrides,
  });
}

function token(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'enemy',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

describe('валидация токенов: шаг 0.25', () => {
  it('принимает четверть-клетки, включая старые полуклетки', () => {
    for (const [x, y] of [
      [4.75, 3.75],
      [5.25, 4],
      [0, 0],
    ] as const) {
      const parsed = parseSceneValue(
        sceneWith({ tokens: [token({ id: 'tk_AAAAAAAAAA', x, y })] }),
        null,
        true,
      );
      expect(parsed.tokens[0]).toMatchObject({ x, y });
    }
  });

  it('отклоняет шаг 0.3 и координату вне сетки', () => {
    expect(() =>
      parseSceneValue(
        sceneWith({ tokens: [token({ id: 'tk_AAAAAAAAAA', x: 4.3, y: 3 })] }),
        null,
        true,
      ),
    ).toThrow('token.x must be snapped');
    expect(() =>
      parseScenePatch(
        { tokens: [token({ id: 'tk_AAAAAAAAAA', x: 4.3, y: 3 })] },
        GRID,
      ),
    ).toThrow('token.x must be snapped');
  });
});

describe('обход стен при расстановке', () => {
  it('на 0.5 вплотную к стене нельзя, на 0.25 — можно', () => {
    const scene = sceneWith();
    // Стена занимает y 5…6 (полоса 4.88…6.12). Токен над ней:
    expect(tokenFootprintClearsWalls(scene, 5, 4, 1)).toBe(false);
    expect(tokenFootprintClearsWalls(scene, 5, 4.5, 1)).toBe(false);
    expect(tokenFootprintClearsWalls(scene, 5, 3.75, 1)).toBe(true);
    expect(tokenFootprintClearsWalls(scene, 5, 6.25, 1)).toBe(true);
  });

  it('moveToken примагничивает к ближайшей свободной точке, не на стену', () => {
    const source = sceneWith({
      tokens: [token({ id: 'tk_A', x: 5, y: 3.75 })],
    });
    const moved = moveToken(source, 'tk_A', { x: 5, y: 4.75 });
    const placed = moved.tokens[0];
    expect(placed.x).toBe(5);
    expect(placed.y).toBe(3.75);
    expect(tokenFootprintClearsWalls(moved, placed.x, placed.y, 1)).toBe(true);
  });

  it('moveToken на четверть-сетку: 0.25-сдвиг сохраняется', () => {
    const source = sceneWith({ tokens: [token({ id: 'tk_A', x: 1, y: 1 })] });
    const moved = moveToken(source, 'tk_A', { x: 1.25, y: 1.5 });
    expect(moved.tokens[0]).toMatchObject({ x: 1.25, y: 1.5 });
  });

  it('addToken на стене встаёт в свободную точку рядом', () => {
    const source = sceneWith();
    const added = addToken(source, token({ id: 'tk_A', x: 5, y: 5 }));
    const placed = added.tokens[0];
    expect(tokenFootprintClearsWalls(added, placed.x, placed.y, 1)).toBe(true);
    expect([placed.x, placed.y]).not.toEqual([5, 5]);
    expect(placed.x).toBeGreaterThanOrEqual(0);
    expect(placed.y).toBeGreaterThanOrEqual(0);
  });

  it('findNearestTokenPlacement возвращает null, если вся сцена в стене', () => {
    // Стена — контур, а не заливка: чтобы занять всю сетку, ставим по
    // вертикальной стене-полосе каждые полклетки (капсулы перекрывают всё).
    const walls: ScenePrimitive[] = [];
    for (let x = 0; x < GRID.cols; x += 0.5) {
      walls.push({
        id: `sp_${String(walls.length).padStart(2, '0')}AAAAAAAA`,
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x,
        y: 0,
        w: 0.5,
        h: GRID.rows,
      });
    }
    const walled = baseScene({ primitives: walls, tokens: [] });
    expect(findNearestTokenPlacement(walled, 1, { x: 4, y: 4 })).toBeNull();
  });

  it('updateToken при смене размера не ставит токен на стену', () => {
    // 2×2 вплотную к стене сверху: y=2.75..4.75 (зазор 0.13 от полосы 4.88).
    const source = sceneWith({
      tokens: [token({ id: 'tk_A', x: 5, y: 2.75, size: 2 })],
    });
    expect(tokenFootprintClearsWalls(source, 5, 2.75, 2)).toBe(true);
    const enlarged = updateToken(source, 'tk_A', { size: 3 });
    const placed = enlarged.tokens[0];
    expect(
      tokenFootprintClearsWalls(enlarged, placed.x, placed.y, placed.size),
    ).toBe(true);
  });

  it('токен без правки позиции остаётся на месте (legacy на стене)', () => {
    const source = sceneWith({
      tokens: [token({ id: 'tk_A', x: 5.5, y: 5.5 })],
    });
    expect(tokenFootprintClearsWalls(source, 5.5, 5.5, 1)).toBe(false);
    const renamed = updateToken(source, 'tk_A', { label: 'Новое имя' });
    expect(renamed.tokens[0]).toMatchObject({
      x: 5.5,
      y: 5.5,
      label: 'Новое имя',
    });
  });

  it('duplicateTokens не ставит копию на стену', () => {
    const source = sceneWith({
      tokens: [token({ id: 'tk_A', x: 5, y: 3.75 })],
    });
    const { scene } = duplicateTokens(source, ['tk_A']);
    const copy = scene.tokens[1];
    expect(tokenFootprintClearsWalls(scene, copy.x, copy.y, copy.size)).toBe(
      true,
    );
  });
});

describe('групповой сдвиг с обходом стен', () => {
  it('токены двигаются шагом 0.25, фигуры — 0.5', () => {
    const source = sceneWith({ tokens: [token({ id: 'tk_A', x: 1, y: 1 })] });
    const tokenOnly = translateSelectionInGrid(
      source,
      { kind: 'token', id: 'tk_A' },
      0.25,
      0,
    );
    expect(tokenOnly.tokens[0]).toMatchObject({ x: 1.25, y: 1 });

    const withShape = baseScene({
      primitives: [WALL],
      tokens: [token({ id: 'tk_A', x: 1, y: 1 })],
    });
    const mixed = translateSelectionInGrid(
      withShape,
      {
        kind: 'mixed',
        primitiveIds: ['sp_AAAAAAAAAA'],
        tokenIds: ['tk_A'],
      },
      0.25,
      0,
    );
    // Смешанный набор: шаг 0.5; 0.25 округляется до 0 (или 0.5), но не 0.25.
    expect(Number.isInteger(mixed.tokens[0].x * 2)).toBe(true);
  });

  it('группа из двух токенов не протыкает стену и сохраняет смещения', () => {
    const source = sceneWith({
      tokens: [
        token({ id: 'tk_A', x: 4.75, y: 3.75 }),
        token({ id: 'tk_B', x: 5.75, y: 3.75 }),
      ],
    });
    const moved = translateSelectionInGrid(
      source,
      {
        kind: 'mixed',
        primitiveIds: [],
        tokenIds: ['tk_A', 'tk_B'],
      },
      0,
      1,
    );
    // Оба подошли к стене: сдвиг ограничен, на стену никто не встал.
    for (const placed of moved.tokens) {
      expect(
        tokenFootprintClearsWalls(moved, placed.x, placed.y, placed.size),
      ).toBe(true);
    }
    expect(moved.tokens[1].x - moved.tokens[0].x).toBe(1);
    expect(moved.tokens[1].y - moved.tokens[0].y).toBe(0);
  });
});

describe('makeToken', () => {
  it('снапит угол токена к 0.25', () => {
    const created = makeToken(GRID, { x: 2.31, y: 3.18 }, { label: 'Страж' });
    expect(created).toMatchObject({ x: 2.25, y: 3.25 });
  });
});

describe('обход area-стены', () => {
  const AREA_WALL: ScenePrimitive = {
    id: 'sp_AREA000010',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    x: 5,
    y: 5,
    w: 4,
    h: 4,
  };
  const HOLE_WALL: ScenePrimitive = {
    id: 'sp_AREA000011',
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    points: [
      { x: 3, y: 3 },
      { x: 13, y: 3 },
      { x: 13, y: 13 },
      { x: 3, y: 13 },
    ],
    holes: [
      [
        { x: 6, y: 6 },
        { x: 10, y: 6 },
        { x: 10, y: 10 },
        { x: 6, y: 10 },
      ],
    ],
  };

  it('площадь блокирует токен внутри, а не только у кромки', () => {
    const scene = baseScene({ primitives: [AREA_WALL], tokens: [] });
    expect(tokenFootprintClearsWalls(scene, 6, 6, 1)).toBe(false);
    expect(tokenFootprintClearsWalls(scene, 7, 7, 1)).toBe(false);
    expect(tokenFootprintClearsWalls(scene, 2, 2, 1)).toBe(true);
  });

  it('токен в дырке area-стены остаётся допустимым, у кромки дырки — нет', () => {
    const scene = baseScene({ primitives: [HOLE_WALL], tokens: [] });
    expect(tokenFootprintClearsWalls(scene, 7, 7, 1)).toBe(true);
    expect(tokenFootprintClearsWalls(scene, 5.8, 7, 1)).toBe(false);
    expect(tokenFootprintClearsWalls(scene, 6, 6, 1)).toBe(false);
  });
});
