import { describe, expect, it } from 'vitest';

import {
  parseSceneValue,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import { normalizeImportedGeometry } from '@/lib/transfer/import-geometry';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * Snap-нормализация `path` при импорте: опорные точки кривой (anchors)
 * округляются к 0.5 и клампятся в сетку; `closed`, `width`, `groupId` и
 * стиль сохраняются, чтобы schema v6 не теряла поля при переносе.
 */

const PATH_ID = 'sp_0000000004';
const GROUP_ID = 'grp_0000000001';

function pathPrimitive(overrides: Record<string, unknown> = {}) {
  return {
    id: PATH_ID,
    kind: 'path',
    role: 'wall',
    opacity: 0.8,
    points: [
      { x: 0.2, y: 0.3 },
      { x: 3.3, y: 2.8 },
      { x: 5.7, y: 1.2 },
    ],
    closed: false,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0123456789',
    kind: 'rect',
    role: 'floor',
    opacity: 0.8,
    x: 1.3,
    y: 2.2,
    w: 2.7,
    h: 3.1,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function ellipse(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_ABCDEFGHJK',
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 2.75,
    cy: 2.25,
    rx: 0.75,
    ry: 0.75,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function expectStrictlyValid(
  primitives: ScenePrimitive[],
  tokens: SceneToken[] = [],
): void {
  const valid = parseSceneValue(
    makeTestScene({ primitives, tokens }),
    null,
    true,
  );
  expect(valid.primitives).toHaveLength(primitives.length);
  expect(valid.tokens).toHaveLength(tokens.length);
}

describe('path: опорные точки, closed/width/groupId', () => {
  it('снапит anchors открытой кривой и сохраняет width, groupId и стиль', () => {
    const source = pathPrimitive({
      width: 0.4,
      groupId: GROUP_ID,
      dash: true,
      dashSpacing: 2.5,
      label: 'Стена',
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toMatchObject({
      id: PATH_ID,
      kind: 'path',
      role: 'wall',
      opacity: 0.8,
      closed: false,
      width: 0.4,
      groupId: GROUP_ID,
      dash: true,
      dashSpacing: 2.5,
      label: 'Стена',
      points: [
        { x: 0, y: 0.5 },
        { x: 3.5, y: 3 },
        { x: 5.5, y: 1 },
      ],
    });
    expectStrictlyValid(primitives);
  });

  it('замкнутая кривая: точка вне сетки клампится, width не появляется', () => {
    const source = pathPrimitive({
      closed: true,
      groupId: GROUP_ID,
      points: [
        { x: -1, y: 20 },
        { x: 25, y: -2 },
        { x: 10.4, y: 8.2 },
      ],
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toMatchObject({
      kind: 'path',
      closed: true,
      groupId: GROUP_ID,
      points: [
        { x: 0, y: 16 },
        { x: 24, y: 0 },
        { x: 10.5, y: 8 },
      ],
    });
    expect(primitives[0]).not.toHaveProperty('width');
    expectStrictlyValid(primitives);
  });

  it('не теряет path среди остальных примитивов и идемпотентен', () => {
    const path = pathPrimitive({ width: 0.24, groupId: GROUP_ID });
    const others = [rect({ x: 1.3, y: 2.2 }), ellipse({ cx: 2.75, cy: 2.25 })];
    const once = normalizeImportedGeometry(GRID, [...others, path], []);
    expect(once.primitives).toHaveLength(3);
    expect(once.primitives[2]).toMatchObject({
      kind: 'path',
      width: 0.24,
      groupId: GROUP_ID,
    });
    const twice = normalizeImportedGeometry(GRID, once.primitives, []);
    expect(twice).toEqual(once);
    expectStrictlyValid(once.primitives);
  });
});
