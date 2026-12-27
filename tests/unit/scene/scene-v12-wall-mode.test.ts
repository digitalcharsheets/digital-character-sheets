import { describe, expect, it } from 'vitest';

import {
  addVertexAt,
  duplicatePrimitives,
  makeEllipse,
  makePath,
  makePolygon,
  makePolyline,
  makeRect,
  normalizeSceneRecord,
  parseSceneValue,
  resolveWallMode,
  SCENE_SCHEMA_VERSION,
  updateShapeGeometry,
  updateShapeRole,
  updateWallMode,
  upgradeSceneV11,
  type ScenePrimitive,
} from '@/lib/scene';

import { testArc, testPath } from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

function rawScene(primitives: unknown[], version = 12) {
  return {
    ...makeTestScene(),
    v: version,
    primitives,
  } as unknown as Record<string, unknown>;
}

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...overrides,
  };
}

function polygon(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000002',
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ],
    ...overrides,
  };
}

describe('v12: wallMode', () => {
  it('замкнутая стена без поля получает дефолт area', () => {
    const parsed = parseSceneValue(rawScene([rect()]), null, false);
    expect(parsed.v).toBe(SCENE_SCHEMA_VERSION);
    expect(parsed.primitives[0]).toMatchObject({ wallMode: 'area' });
  });
  it('явный режим сохраняется', () => {
    const parsed = parseSceneValue(
      rawScene([rect({ wallMode: 'line' })]),
      null,
      false,
    );
    expect(parsed.primitives[0]).toMatchObject({ wallMode: 'line' });
  });
  it('открытая стена и не-стена не хранят режим', () => {
    const open = {
      id: 'sp_0000000003',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
      ],
    };
    const parsed = parseSceneValue(rawScene([open]), null, false);
    expect(parsed.primitives[0]).not.toHaveProperty('wallMode');
    expect(() =>
      parseSceneValue(
        rawScene([open, rect({ wallMode: 'line' })]),
        null,
        false,
      ),
    ).not.toThrow();
    expect(() =>
      parseSceneValue(
        rawScene([
          {
            id: 'sp_0000000004',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 2, y: 2 },
              { x: 6, y: 2 },
            ],
            wallMode: 'line',
          },
        ]),
        null,
        false,
      ),
    ).toThrow('wallMode is allowed only for closed wall shapes');
  });

  it('wallMode запрещён у не-стены, метки и с неверным значением', () => {
    for (const primitive of [
      rect({ role: 'floor', wallMode: 'line' }),
      {
        ...rect({ wallMode: 'line' }),
        id: 'sp_0000000005',
        kind: 'label',
        text: 'x',
        x: 2,
        y: 2,
        opacity: 1,
      },
      rect({ wallMode: 'solid' }),
    ]) {
      expect(() =>
        parseSceneValue(rawScene([primitive]), null, false),
      ).toThrow();
    }
  });

  it('v11→v12: тонкие rect и малые ellipse — area, остальные закрытые — line, открытые без поля', () => {
    const primitives = [
      rect({ id: 'sp_0000000001', x: 1, y: 1, w: 22, h: 0.5 }),
      rect({ id: 'sp_0000000002', x: 4, y: 4, w: 16, h: 10 }),
      {
        id: 'sp_0000000003',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 7,
        cy: 7,
        rx: 1,
        ry: 1,
      },
      {
        id: 'sp_0000000004',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 12,
        cy: 8,
        rx: 8,
        ry: 6,
      },
      polygon({ id: 'sp_0000000005' }),
      testPath({
        id: 'sp_0000000006',
        role: 'wall',
        contours: [
          {
            closed: true,
            start: { x: 2, y: 2 },
            segments: [
              { type: 'L', x: 6, y: 2 },
              { type: 'L', x: 6, y: 6 },
              { type: 'L', x: 2, y: 6 },
            ],
          },
        ],
      }),
      testPath({ id: 'sp_0000000007', role: 'wall' }),
      testArc({ id: 'sp_0000000008', closed: true }),
      testArc({ id: 'sp_0000000009', closed: false }),
    ];
    const parsed = normalizeSceneRecord(rawScene(primitives, 11))!;
    expect(parsed.v).toBe(12);
    const modes = parsed.primitives.map((primitive) =>
      'wallMode' in primitive ? primitive.wallMode : null,
    );
    expect(modes).toEqual([
      'area',
      'line',
      'area',
      'line',
      'line',
      'line',
      null,
      'line',
      null,
    ]);
    expect(upgradeSceneV11(rawScene(primitives, 11))).toMatchObject({
      v: 12,
    });
  });

  it('v11 с wallMode не поднимается', () => {
    expect(
      normalizeSceneRecord(rawScene([rect({ wallMode: 'line' })], 11)),
    ).toBeNull();
    expect(
      upgradeSceneV11(rawScene([rect({ wallMode: 'line' })], 11)),
    ).toBeNull();
  });
});

describe('resolveWallMode', () => {
  it('возвращает area по умолчанию только для замкнутой стены', () => {
    expect(
      resolveWallMode({
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 0.5,
      }),
    ).toBe('area');
    expect(
      resolveWallMode({
        id: 'sp_0000000002',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 0.5,
        wallMode: 'line',
      }),
    ).toBe('line');
    expect(
      resolveWallMode({
        id: 'sp_0000000003',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
        ],
      }),
    ).toBeUndefined();
    expect(
      resolveWallMode({
        id: 'sp_0000000004',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 4,
      }),
    ).toBeUndefined();
  });
});

describe('редактор: режим стены', () => {
  function sceneWith(primitives: unknown[]) {
    return makeTestScene({ primitives: primitives as ScenePrimitive[] });
  }

  it('updateWallMode меняет одну и несколько стен, игнорирует открытые/не-стены', () => {
    const first = rect({ wallMode: 'line', id: 'sp_wm_first' });
    const second = polygon({ wallMode: 'line', id: 'sp_wm_second' });
    const open = {
      id: 'sp_wm_open',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 4, y: 1 },
      ],
    };
    const floor = rect({ role: 'floor', id: 'sp_wm_floor' });
    const source = sceneWith([first, second, open, floor]);
    const put = (next: ReturnType<typeof updateWallMode>, ids: string[]) =>
      next.primitives
        .filter((primitive) => ids.includes(primitive.id))
        .map((primitive) =>
          'wallMode' in primitive ? primitive.wallMode : null,
        );

    const area = updateWallMode(source, first.id, 'area');
    expect(put(area, [first.id])).toEqual(['area']);
    const both = updateWallMode(
      updateWallMode(source, [first.id, second.id], 'area'),
      [first.id, second.id],
      'line',
    );
    expect(put(both, [first.id, second.id])).toEqual(['line', 'line']);
    expect(updateWallMode(source, open.id, 'area')).toBe(source);
    expect(updateWallMode(source, floor.id, 'area')).toBe(source);
    expect(updateWallMode(source, first.id, 'line')).toBe(source);
  });

  it('updateShapeRole: закрытая стена получает area, уход с wall снимает поле, открытая не хранит', () => {
    const floor = rect({ role: 'floor', id: 'sp_wm_role' });
    const base = sceneWith([floor]);
    const asWall = updateShapeRole(base, floor.id, 'wall').primitives[0];
    expect(asWall).toMatchObject({ role: 'wall', wallMode: 'area' });
    const lineWall = updateShapeRole(
      sceneWith([rect({ role: 'wall', wallMode: 'line', id: 'sp_wm_line' })]),
      'sp_wm_line',
      'wall',
    ).primitives[0];
    expect(lineWall).toMatchObject({ role: 'wall', wallMode: 'line' });
    const back = updateShapeRole(
      updateShapeRole(base, floor.id, 'wall'),
      floor.id,
      'floor',
    ).primitives[0];
    expect('wallMode' in back).toBe(false);

    const open = {
      id: 'sp_wm_open_role',
      kind: 'polyline',
      role: 'floor',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 4, y: 1 },
      ],
    };
    const openScene = sceneWith([open]);
    expect(
      'wallMode' in updateShapeRole(openScene, open.id, 'wall').primitives[0],
    ).toBe(false);
  });

  it('geometry и vertex-edit сохраняют/нормализуют режим', () => {
    const area = rect({ wallMode: 'area', id: 'sp_wm_geom' });
    const geometric = updateShapeGeometry(sceneWith([area]), area.id, {
      w: 5,
    }).primitives[0];
    expect(geometric).toMatchObject({ wallMode: 'area', w: 5 });

    const stale = testPath({
      id: 'sp_wm_stale',
      role: 'wall',
      wallMode: 'area',
    });
    const source = sceneWith([stale]);
    const edited = addVertexAt(source, stale.id, { x: 2.5, y: 1.5 });
    expect(edited.primitives[0]).not.toHaveProperty('wallMode');
  });

  it('duplicate сохраняет режим; невалидные комбинации не появляются', () => {
    const wall = rect({ wallMode: 'area', id: 'sp_wm_dup' });
    const source = sceneWith([wall]);
    const copy = duplicatePrimitives(source, [wall.id]).scene;
    expect(copy.primitives).toHaveLength(2);
    expect(copy.primitives[1]).toMatchObject({ wallMode: 'area' });
  });
});
describe('v12: новые замкнутые стены редактора', () => {
  it('фабрики rect/ellipse/polygon/path дают area, открытая polyline — без режима', () => {
    const grid = { cols: 24, rows: 16, unit: 'ft' as const, size: 5 };
    const rect = makeRect(grid, { x: 1, y: 1 }, { x: 5, y: 4 }, 'wall')!;
    const ellipse = makeEllipse(grid, { x: 1, y: 5 }, { x: 4, y: 8 }, 'wall')!;
    const polygon = makePolygon(
      [
        { x: 6, y: 1 },
        { x: 10, y: 1 },
        { x: 8, y: 4 },
      ],
      'wall',
    );
    const closedPath = makePath(
      grid,
      [
        { x: 11, y: 1 },
        { x: 14, y: 1 },
        { x: 14, y: 4 },
        { x: 11, y: 4 },
      ],
      { role: 'wall', closed: true },
    );
    const open = makePolyline(
      [
        { x: 1, y: 10 },
        { x: 5, y: 10 },
      ],
      'wall',
    );
    for (const shape of [rect, ellipse, polygon, closedPath]) {
      expect(resolveWallMode(shape), shape.kind).toBe('area');
    }
    expect(resolveWallMode(open)).toBeUndefined();
  });
});
