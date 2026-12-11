import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  duplicateTokens,
  makePolygon,
  makePolyline,
  makeToken,
  updatePolylineDash,
} from '@/lib/parties/scene-edit';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('пунктир и дубликаты токенов', () => {
  it('включает пунктир у линии и не трогает полигоны', () => {
    const line = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
      ],
      'wall',
    );
    const source = addPrimitive(scene(), line);
    const dashed = updatePolylineDash(source, line.id, true);
    expect(dashed.primitives[0]).toMatchObject({ dash: true });
    const solid = updatePolylineDash(dashed, line.id, false);
    expect((solid.primitives[0] as { dash?: boolean }).dash).toBeUndefined();

    const polygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 4, y: 1 },
        { x: 4, y: 4 },
      ],
      'wall',
    );
    const withPolygon = addPrimitive(scene(), polygon);
    expect(
      updatePolylineDash(withPolygon, polygon.id, true).primitives[0],
    ).not.toHaveProperty('dash');
  });

  it('дублирует токен игрока со сдвигом и новым id', () => {
    const token = makeToken(
      GRID,
      { x: 4, y: 4 },
      {
        label: 'Чума Воин',
        kind: 'pc',
      },
    );
    const source = addToken(scene(), token);
    const duplicated = duplicateTokens(source, [token.id]);
    expect(duplicated.scene.tokens).toHaveLength(2);
    expect(duplicated.ids[0]).not.toBe(token.id);
    expect(duplicated.scene.tokens[1]).toMatchObject({
      id: duplicated.ids[0],
      kind: 'pc',
      label: 'Чума Воин',
      x: 4.5,
      y: 4.5,
    });
  });
});
