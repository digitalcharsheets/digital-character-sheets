import { describe, expect, it } from 'vitest';

import {
  parseSceneValue,
  scenePointCount,
  sceneWithinLimits,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  expectPrimitiveOnHalfGrid,
  expectTokenOnHalfGrid,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import {
  WALL_MODES_BACKGROUND,
  WALL_MODES_GRID,
  WALL_MODES_IDS,
  WALL_MODES_PATCH,
  WALL_MODES_PRIMITIVES,
  WALL_MODES_SCENE_NAME,
  WALL_MODES_TEXTURE,
  WALL_MODES_TOKEN_IDS,
  WALL_MODES_TOKENS,
} from '@tests/support/scene-wall-modes';

function record() {
  return makeTestScene({
    name: WALL_MODES_SCENE_NAME,
    grid: WALL_MODES_GRID,
    background: WALL_MODES_BACKGROUND,
    texture: WALL_MODES_TEXTURE,
    primitives: WALL_MODES_PRIMITIVES,
    tokens: WALL_MODES_TOKENS,
  });
}

describe('фикстура «Wall modes»', () => {
  it('проходит strict v12, лимиты и сетку 0.5', () => {
    const parsed = parseSceneValue(record(), null, true);
    expect(parsed.v).toBe(12);
    expect(parsed.grid).toEqual(WALL_MODES_GRID);
    expect(parsed.background).toBe(WALL_MODES_BACKGROUND);
    expect(parsed.texture).toBe(WALL_MODES_TEXTURE);
    expect(parsed.tokens).toHaveLength(3);
    expect(sceneWithinLimits(parsed)).toBe(true);
    expect(scenePointCount(parsed)).toBeLessThanOrEqual(600);
    for (const primitive of WALL_MODES_PRIMITIVES) {
      expectPrimitiveOnHalfGrid(primitive, WALL_MODES_GRID);
    }
    for (const token of WALL_MODES_TOKENS) {
      expectTokenOnHalfGrid(token, WALL_MODES_GRID);
    }
  });

  it('закрытые rect/ellipse/polygon/path имеют line и area; открытые — без режима', () => {
    const byId = new Map<string, ScenePrimitive>(
      WALL_MODES_PRIMITIVES.map((primitive) => [primitive.id, primitive]),
    );
    for (const id of [
      WALL_MODES_IDS.areaRect,
      WALL_MODES_IDS.areaEllipse,
      WALL_MODES_IDS.areaPolygon,
      WALL_MODES_IDS.areaPath,
      WALL_MODES_IDS.tokenWall,
    ]) {
      expect(byId.get(id)).toMatchObject({ wallMode: 'area', role: 'wall' });
    }
    for (const id of [
      WALL_MODES_IDS.lineRect,
      WALL_MODES_IDS.lineEllipse,
      WALL_MODES_IDS.linePolygon,
      WALL_MODES_IDS.linePath,
    ]) {
      expect(byId.get(id)).toMatchObject({ wallMode: 'line', role: 'wall' });
    }
    for (const id of [
      WALL_MODES_IDS.openPolyline,
      WALL_MODES_IDS.openPath,
      WALL_MODES_IDS.openArc,
    ]) {
      const primitive = byId.get(id);
      expect(primitive).toBeDefined();
      expect(primitive && 'wallMode' in primitive).toBe(false);
    }
  });

  it('три токена — за, на и перед area-стеной', () => {
    expect(WALL_MODES_TOKENS.map((token) => token.label)).toEqual([
      'Behind wall',
      'On wall',
      'Before wall',
    ]);
    expect(WALL_MODES_TOKEN_IDS.behind).toBe(WALL_MODES_TOKENS[0].id);
    const wall = WALL_MODES_PRIMITIVES.find(
      (primitive) => primitive.id === WALL_MODES_IDS.tokenWall,
    );
    expect(wall?.kind).toBe('rect');
    if (wall?.kind === 'rect') {
      expect(wall.y).toBe(12);
      expect(WALL_MODES_TOKENS[0].y).toBeLessThan(wall.y);
      expect(WALL_MODES_TOKENS[1].y).toBeGreaterThanOrEqual(wall.y);
      expect(WALL_MODES_TOKENS[1].y).toBeLessThan(wall.y + wall.h);
      expect(WALL_MODES_TOKENS[2].y).toBeGreaterThan(wall.y + wall.h);
    }
  });
});
