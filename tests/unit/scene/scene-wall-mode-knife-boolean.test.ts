import { describe, expect, it } from 'vitest';

import {
  booleanOperation,
  canBoolean,
  isClosedPrimitive,
  knifePrimitiveIdsCrossedBySegment,
  makeEllipse,
  makeRect,
  mergePrimitives,
  splitClosedPrimitivesByLine,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { rectPrimitive } from '@tests/support/scene-affine-fixtures';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import { point } from '@tests/support/scene-knife-curves';

function sceneWith(primitives: ScenePrimitive[]): SceneRecord {
  return makeTestScene({ primitives });
}

function rectWall(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  mode: 'line' | 'area',
): ScenePrimitive {
  return {
    ...makeRect(GRID, point(x, y), point(x + w, y + h), 'wall')!,
    id,
    wallMode: mode,
  };
}

function created(scene: SceneRecord, ids: string[]): ScenePrimitive[] {
  return scene.primitives.filter((primitive) => ids.includes(primitive.id));
}

function areaDonut(): ScenePrimitive {
  return {
    id: 'sp_AREA000001',
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    points: [point(2, 2), point(10, 2), point(10, 10), point(2, 10)],
    holes: [[point(5, 5), point(7, 5), point(7, 7), point(5, 7)]],
  };
}

describe('нож: area-стена как площадь', () => {
  const area = rectWall('sp_AREA000002', 2, 2, 8, 8, 'area');
  const line = rectWall('sp_WNX0000003', 2, 2, 8, 8, 'line');

  it('Split area-стены даёт замкнутые части с wallMode area', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith([area]),
      [area.id],
      point(0, 6),
      point(12, 6),
    )!;
    const parts = created(result.scene, result.createdIds);
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => isClosedPrimitive(part))).toBe(true);
    expect(parts.every((part) => part.kind === 'polygon')).toBe(true);
    expect(
      parts.every((part) => part.kind !== 'label' && part.role === 'wall'),
    ).toBe(true);
    expect(
      parts.every((part) => 'wallMode' in part && part.wallMode === 'area'),
    ).toBe(true);
  });

  it('Split line-стены остаётся контурным: открытые polyline без wallMode', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith([line]),
      [line.id],
      point(0, 6),
      point(12, 6),
    )!;
    const parts = created(result.scene, result.createdIds);
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.kind === 'polyline')).toBe(true);
    expect(parts.every((part) => !('wallMode' in part))).toBe(true);
  });

  it('стиль area-части сохраняет label/группу/пунктир/прозрачность', () => {
    const styled = {
      ...rectWall('sp_AREA000005', 2, 2, 8, 8, 'area'),
      label: 'Стена',
      groupId: 'grp_0000000001',
      dash: true,
      dashSpacing: 2,
      opacity: 0.6,
    };
    const result = splitClosedPrimitivesByLine(
      sceneWith([styled]),
      [styled.id],
      point(0, 6),
      point(12, 6),
    )!;
    const parts = created(result.scene, result.createdIds);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.kind !== 'label' && part.opacity).toBe(0.6);
      expect(part.kind !== 'label' && part.groupId).toBe('grp_0000000001');
      expect(part.kind !== 'label' && part.dash).toBe(true);
      expect(part.kind !== 'label' && part.dashSpacing).toBe(2);
    }
    expect(
      parts.filter((part) => part.kind !== 'label' && part.label),
    ).toHaveLength(1);
  });

  it('Window area-стены вырезает полосу, не превращая площадь в контур', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith([area]),
      [area.id],
      point(0, 6),
      point(12, 6),
      { mode: 'window', windowSize: 1 },
    )!;
    const parts = created(result.scene, result.createdIds);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((part) => isClosedPrimitive(part))).toBe(true);
    expect(
      parts.every((part) => 'wallMode' in part && part.wallMode === 'area'),
    ).toBe(true);
  });

  it('площадь с дыркой и эллипс сохраняют area', () => {
    const donut = areaDonut();
    const split = splitClosedPrimitivesByLine(
      sceneWith([donut]),
      [donut.id],
      point(0, 6),
      point(12, 6),
    )!;
    const donutParts = created(split.scene, split.createdIds);
    expect(donutParts.length).toBeGreaterThan(0);
    expect(
      donutParts.every(
        (part) => 'wallMode' in part && part.wallMode === 'area',
      ),
    ).toBe(true);
    const ellipse = {
      ...makeEllipse(GRID, point(5, 5), point(11, 11), 'wall')!,
      id: 'sp_AREA000004',
      wallMode: 'area' as const,
    };
    const ellipseSplit = splitClosedPrimitivesByLine(
      sceneWith([ellipse]),
      [ellipse.id],
      point(0, 8),
      point(16, 8),
    )!;
    expect(
      created(ellipseSplit.scene, ellipseSplit.createdIds).every(
        (part) => 'wallMode' in part && part.wallMode === 'area',
      ),
    ).toBe(true);
  });

  it('area-стена с matrix режется через мировой fill-путь и сохраняет area', () => {
    const moved = rectPrimitive({
      id: 'sp_AREA000006',
      role: 'wall',
      wallMode: 'area',
      matrix: [1, 0, 0, 1, 2, 1],
    });
    const result = splitClosedPrimitivesByLine(
      sceneWith([moved]),
      [moved.id],
      point(0, 6.5),
      point(24, 6.5),
    )!;
    const parts = created(result.scene, result.createdIds);
    expect(parts.length).toBeGreaterThan(0);
    expect(
      parts.every(
        (part) =>
          isClosedPrimitive(part) &&
          'wallMode' in part &&
          part.wallMode === 'area',
      ),
    ).toBe(true);
  });

  it('Window-таргетинг area-стены идёт по площади, line-стены — по контуру', () => {
    const areaScene = sceneWith([area]);
    const lineScene = sceneWith([line]);
    const inside = [point(4, 4), point(5, 5)] as const;
    expect(
      knifePrimitiveIdsCrossedBySegment(areaScene, inside[0], inside[1], {
        mode: 'window',
      }),
    ).toEqual([area.id]);
    expect(
      knifePrimitiveIdsCrossedBySegment(lineScene, inside[0], inside[1], {
        mode: 'window',
      }),
    ).toEqual([]);
  });
});

describe('Boolean: area-стены участвуют, line-стены исключены', () => {
  const first = rectWall('sp_AREA000010', 2, 2, 6, 6, 'area');
  const second = rectWall('sp_AREA000011', 5, 5, 6, 6, 'area');
  const line = rectWall('sp_WNX0000012', 2, 2, 6, 6, 'line');

  it('merge/subtract area-стен наследуют wallMode area', () => {
    const scene = sceneWith([first, second]);
    const merged = booleanOperation(scene, {
      kind: 'merge',
      ids: [first.id, second.id],
    });
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.scene.primitives).toHaveLength(1);
      const result = merged.scene.primitives[0];
      expect(result).toMatchObject({ role: 'wall', wallMode: 'area' });
    }
    const subtracted = booleanOperation(scene, {
      kind: 'subtract',
      ids: [first.id, second.id],
      baseId: first.id,
    });
    expect(subtracted.ok).toBe(true);
    if (subtracted.ok) {
      expect(
        subtracted.scene.primitives.every(
          (primitive) =>
            'wallMode' in primitive && primitive.wallMode === 'area',
        ),
      ).toBe(true);
    }
  });

  it('line-стена недоступна для Boolean; смешанный набор возвращает line_wall', () => {
    const scene = sceneWith([first, line]);
    expect(canBoolean(scene, [first.id, line.id])).toBe(false);
    expect(mergePrimitives(scene, [first.id, line.id])).toBeNull();
    expect(
      booleanOperation(scene, { kind: 'merge', ids: [first.id, line.id] }),
    ).toEqual({ ok: false, reason: 'line_wall' });
    expect(scene.primitives).toHaveLength(2);
  });

  it('две area-стены доступны, хотя line-стена в сцене есть', () => {
    const scene = sceneWith([first, second, line]);
    expect(canBoolean(scene, [first.id, second.id])).toBe(true);
    expect(mergePrimitives(scene, [first.id, second.id])).not.toBeNull();
  });
});
