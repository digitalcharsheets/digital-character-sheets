import { describe, expect, it } from 'vitest';

import {
  DIORAMA_CELL_PX,
  dioramaObjects,
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  scenePointCount,
  sceneWithinLimits,
  surfaceStyle,
  toRenderModelFromRecord,
  wallDashArray,
  wallWidthCells,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  expectPrimitiveOnHalfGrid,
  expectTokenOnHalfGrid,
} from '@tests/support/scene-fixtures';
import {
  WALLS_PRIMITIVE_IDS as ID,
  WALLS_BACKGROUND,
  WALLS_EXPECTED,
  WALLS_GRID,
  WALLS_PATCH,
  WALLS_PRIMITIVE_IDS,
  WALLS_SCENE_NAME,
} from '@tests/support/scene-walls';

/**
 * ─── LANDMARK: WALL STYLES FIXTURE CONTRACT ───────────────────────────────
 * Visual-фикстура R-11 обязана проходить строгий серверный разбор: `width`
 * только там, где его допускает схема, `dash`/`dashSpacing` в диапазонах,
 * геометрия на сетке 0.5. Заодно фиксируем, что шаг пунктира в `surfaceStyle`
 * (flat) и в кромках диорамы считается одинаково — иначе сценарий сравнивал
 * бы разные числа.
 */

const RECORD: SceneRecord = {
  v: SCENE_SCHEMA_VERSION,
  id: 'sc_WSTY000001',
  name: WALLS_SCENE_NAME,
  grid: WALLS_GRID,
  background: WALLS_BACKGROUND,
  texture: 'off',
  primitives: WALLS_PATCH.primitives ?? [],
  tokens: WALLS_PATCH.tokens ?? [],
  visibleToPlayers: true,
  rev: 1,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

const parsed = parseSceneValue(RECORD, new Set(), true);
const byId = (id: string): ScenePrimitive => {
  const found = parsed.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`нет примитива ${id}`);
  return found;
};
const shape = (id: string): SceneShapePrimitive =>
  byId(id) as SceneShapePrimitive;

describe('фикстура «Wall styles»: схема и геометрия', () => {
  it('PATCH и запись проходят строгий разбор и укладываются в лимиты', () => {
    const patch = parseScenePatch(
      JSON.parse(JSON.stringify(WALLS_PATCH)) as Record<string, unknown>,
      WALLS_GRID,
    );
    expect(patch.name).toBe(WALLS_SCENE_NAME);
    expect(patch.grid).toEqual(WALLS_GRID);
    expect(patch.texture).toBe('off');
    expect(patch.visibleToPlayers).toBe(true);
    expect(patch.primitives).toEqual(parsed.primitives);
    expect(patch.tokens).toEqual(parsed.tokens);

    expect(parsed.primitives).toHaveLength(
      Object.keys(WALLS_PRIMITIVE_IDS).length,
    );
    expect(parsed.tokens).toHaveLength(2);
    expect(parsed.primitives.length).toBeLessThanOrEqual(
      SCENE_LIMITS.primitivesPerScene,
    );
    expect(parsed.tokens.length).toBeLessThanOrEqual(
      SCENE_LIMITS.tokensPerScene,
    );
    expect(scenePointCount(parsed)).toBeLessThanOrEqual(
      SCENE_LIMITS.totalPointsPerScene,
    );
    expect(sceneWithinLimits(parsed)).toBe(true);
    // Токены — PC и враг, оба видимые, с ручными виталиями и HP.
    expect(parsed.tokens.map((token) => token.id)).toEqual(
      WALLS_EXPECTED.visibleTokenIds,
    );
    for (const token of parsed.tokens) {
      expect(token.kind === 'pc' || token.kind === 'enemy').toBe(true);
      expect(token.visible).toBe(true);
      expect(token.showHp).toBe(true);
      expect(token.manualVitals).toBeDefined();
    }
    expect(parsed.tokens.map((token) => token.label)).toEqual(
      WALLS_EXPECTED.visibleTokenLabels,
    );
  });

  it('геометрия на сетке 0.5, width у width-фигур, rect без явного width', () => {
    for (const primitive of parsed.primitives) {
      expectPrimitiveOnHalfGrid(primitive, WALLS_GRID);
    }
    for (const token of parsed.tokens) {
      expectTokenOnHalfGrid(token, WALLS_GRID);
    }
    // Толщина задана у polyline/path, а rect-стена фикстуры остаётся без
    // явного width (дефолт 0.24), хотя с v11 поле ей доступно.
    expect(shape(ID.wallThin)).toMatchObject({ width: 0.24 });
    expect(shape(ID.wallMedium)).toMatchObject({ width: 0.45 });
    expect(shape(ID.wallThick)).toMatchObject({ width: 0.8 });
    const closedPath = byId(ID.wallClosedPath);
    expect(closedPath).toMatchObject({
      kind: 'path',
      width: 0.5,
      dash: true,
      dashSpacing: 2,
    });
    if (closedPath.kind === 'path') {
      expect(closedPath.contours).toHaveLength(1);
      expect(closedPath.contours[0].closed).toBe(true);
    }
    // rect-стена фикстуры без width: её толщина — дефолт 0.24.
    expect(shape(ID.wallClosedRect)).toMatchObject({
      kind: 'rect',
      role: 'wall',
      dash: true,
      dashSpacing: 2,

      wallMode: 'line',
    });
    expect('width' in shape(ID.wallClosedRect)).toBe(false);
  });
});

describe('фикстура «Wall styles»: толщина и пунктир', () => {
  it('flat: обводка растёт с width, пунктир — width × dashSpacing', () => {
    for (const item of WALLS_EXPECTED.dashed) {
      const style = surfaceStyle(shape(item.id));
      expect(style.strokeWidth, `${item.id}: толщина flat`).toBe(
        Number(item.flatStroke),
      );
      expect(style.dashArray, `${item.id}: пунктир flat`).toBe(item.dashArray);
    }
    // Сплошные стены: обводка 9.6 / 18 / 32 и никакого пунктира.
    expect(
      WALLS_EXPECTED.thickness.map((item) => ({
        width: surfaceStyle(shape(item.id)).strokeWidth,
        dash: surfaceStyle(shape(item.id)).dashArray,
      })),
    ).toEqual([
      { width: 9.6, dash: undefined },
      { width: 18, dash: undefined },
      { width: 32, dash: undefined },
    ]);
  });

  it('диорама: объекты стен несут тот же dashArray, что flat', () => {
    const model = toRenderModelFromRecord(RECORD);
    const walls = dioramaObjects(model).filter(
      (object): object is DioramaWallObject => object.kind === 'wall',
    );
    const byPrefix = (id: string) =>
      walls.filter((wall) => wall.id.startsWith(`${id}:`));
    for (const item of WALLS_EXPECTED.dashed) {
      const own = byPrefix(item.id);
      expect(own.length, `${item.id}: призмы в диораме`).toBeGreaterThan(0);
      const expected = wallDashArray(
        DIORAMA_CELL_PX * wallWidthCells(shape(item.id)),
        shape(item.id).dashSpacing,
      );
      expect(expected, `${item.id}: шаг`).toBe(item.dashArray);
      for (const wall of own) {
        expect(wall.dash?.dashArray, `${wall.id}: dashArray`).toBe(
          item.dashArray,
        );
        expect(wall.dash?.edges.length).toBeGreaterThan(0);
      }
    }
    for (const id of WALLS_EXPECTED.solidIds) {
      for (const wall of byPrefix(id)) {
        expect(wall.dash, `${wall.id}: без пунктира`).toBeUndefined();
      }
    }
    // Все видимые кромки каждой грани пунктирной стены — в её dash.edges.
    const dashedWalls = walls.filter((wall) => wall.dash !== undefined);
    expect(dashedWalls.length).toBeGreaterThan(20);
    for (const wall of dashedWalls) {
      const edges = wall.dash!.edges;
      for (const face of wall.faces) {
        for (let index = 0; index < face.points.length; index += 1) {
          const a = face.points[index];
          const b = face.points[(index + 1) % face.points.length];
          const found = edges.some(
            (edge) =>
              (Math.abs(edge.from.x - a.x) < 0.011 &&
                Math.abs(edge.from.y - a.y) < 0.011 &&
                Math.abs(edge.to.x - b.x) < 0.011 &&
                Math.abs(edge.to.y - b.y) < 0.011) ||
              (Math.abs(edge.from.x - b.x) < 0.011 &&
                Math.abs(edge.from.y - b.y) < 0.011 &&
                Math.abs(edge.to.x - a.x) < 0.011 &&
                Math.abs(edge.to.y - a.y) < 0.011),
          );
          expect(found, `${wall.id}: ${face.kind}[${index}]`).toBe(true);
        }
      }
    }
  });
});
