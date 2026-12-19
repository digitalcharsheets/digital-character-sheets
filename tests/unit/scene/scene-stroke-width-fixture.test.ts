import { describe, expect, it } from 'vitest';

import {
  dioramaObjects,
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  sceneWithinLimits,
  surfaceStyle,
  toRenderModelFromRecord,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  STROKE_WIDTH_EXPECTED,
  STROKE_WIDTH_GRID,
  STROKE_WIDTH_PATCH,
  STROKE_WIDTH_SCENE_NAME,
  STROKE_WIDTH_TOKENS,
} from '@tests/support/scene-stroke-width';

/**
 * ─── LANDMARK: STROKE WIDTH FIXTURE CONTRACT ──────────────────────────────
 * Visual-фикстура v11 обязана проходить строгий разбор, а её числа совпадать
 * с ожиданиями сценария: flat-обводка 48/9.6 и заметный прирост размаха
 * верхней грани призмы в диораме у каждой пары «1.2 против 0.24» (rect,
 * ellipse, polygon, замкнутая arc). Так геометрия сценария проверяется без
 * браузера.
 */

const RECORD = makeTestScene({
  id: 'sc_SWTH000001',
  name: STROKE_WIDTH_SCENE_NAME,
  grid: STROKE_WIDTH_GRID,
  primitives: STROKE_WIDTH_PATCH.primitives ?? [],
  tokens: STROKE_WIDTH_TOKENS,
  visibleToPlayers: true,
});

const parsed = parseSceneValue(RECORD, new Set(), true);
const shape = (id: string): SceneShapePrimitive => {
  const found: ScenePrimitive | undefined = parsed.primitives.find(
    (primitive) => primitive.id === id,
  );
  if (!found || found.kind === 'label') throw new Error(`нет фигуры ${id}`);
  return found;
};

describe('фикстура «Stroke widths»: схема и геометрия', () => {
  it('PATCH и запись проходят строгий разбор и укладываются в лимиты', () => {
    const patch = parseScenePatch(
      JSON.parse(JSON.stringify(STROKE_WIDTH_PATCH)) as Record<string, unknown>,
      STROKE_WIDTH_GRID,
    );
    expect(patch.name).toBe(STROKE_WIDTH_SCENE_NAME);
    expect(patch.texture).toBe('off');
    expect(patch.primitives).toEqual(parsed.primitives);
    expect(patch.tokens).toEqual(parsed.tokens);
    expect(parsed.primitives).toHaveLength(9);
    expect(parsed.tokens).toHaveLength(2);
    expect(parsed.primitives.length).toBeLessThanOrEqual(
      SCENE_LIMITS.primitivesPerScene,
    );
    expect(sceneWithinLimits(parsed)).toBe(true);
    expect(parsed.tokens.map((token) => token.id)).toEqual(
      STROKE_WIDTH_EXPECTED.visibleTokenIds,
    );
    expect(parsed.tokens.map((token) => token.label)).toEqual(
      STROKE_WIDTH_EXPECTED.visibleTokenLabels,
    );
  });

  it('width 1.2 у толстых фигур, дефолт без поля у парных, токены видимы', () => {
    for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
      expect(shape(pair.thickId), `${pair.kind}: width 1.2`).toMatchObject({
        width: 1.2,
      });
      expect(
        'width' in shape(pair.thinId),
        `${pair.kind}: дефолтная без width`,
      ).toBe(false);
    }
    for (const token of parsed.tokens) {
      expect(token.visible).toBe(true);
      expect(token.showHp).toBe(true);
    }
  });
});

describe('фикстура «Stroke widths»: толщина flat и диорамы', () => {
  it('flat: stroke-width 48 у 1.2 и 9.6 у дефолта, без пунктира', () => {
    for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
      expect(
        surfaceStyle(shape(pair.thickId)).strokeWidth,
        `${pair.kind}: толстая`,
      ).toBe(Number(STROKE_WIDTH_EXPECTED.flatThickStroke));
      expect(
        surfaceStyle(shape(pair.thinId)).strokeWidth,
        `${pair.kind}: дефолтная`,
      ).toBe(Number(STROKE_WIDTH_EXPECTED.flatThinStroke));
      expect(surfaceStyle(shape(pair.thickId)).dashArray).toBeUndefined();
      expect(surfaceStyle(shape(pair.thinId)).dashArray).toBeUndefined();
    }
  });

  it('диорама: верхняя грань призмы толстой стены шире дефолтной', () => {
    const model = toRenderModelFromRecord(RECORD);
    const walls = dioramaObjects(model).filter(
      (object): object is DioramaWallObject => object.kind === 'wall',
    );
    const topSpanX = (id: string): number => {
      const wall = walls.find((item) => item.id === `${id}:s0`);
      if (!wall) throw new Error(`нет призмы ${id}:s0`);
      const top = wall.faces.find((face) => face.kind === 'top');
      if (!top) throw new Error(`нет верхней грани ${id}:s0`);
      const xs = top.points.map((point) => point.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
      const delta = topSpanX(pair.thickId) - topSpanX(pair.thinId);
      expect(delta, `${pair.kind}: призма 1.2 против 0.24`).toBeGreaterThan(
        STROKE_WIDTH_EXPECTED.minDioramaDelta,
      );
    }
  });
});
