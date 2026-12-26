import { describe, expect, it } from 'vitest';

import {
  dioramaObjects,
  isoProject,
  parseScenePatch,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  strokeContentPad,
  surfaceStyle,
  wallWidthCells,
  type DioramaWallObject,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  widthClosedArc as closedArc,
  widthEllipse as ellipse,
  widthError as errorOf,
  WIDTH_GRID as GRID,
  parseWidthPrimitive as parsePrimitive,
  widthPolygon as polygon,
  widthRect as rect,
} from '@tests/support/scene-v11-width';

/**
 * R-11 / scene v11: `width` 0.1…2 у rect, ellipse, polygon и замкнутой arc
 * (раньше — только polyline, открытая arc, path). Здесь — строгий разбор,
 * границы, PATCH и толщина flat/диорамы по width для всех форм. Шаг/клэмп
 * `updatePolylineWidth` и сохранение width операциями — в
 * `scene-v11-width-ops.test.ts`, миграции — в `scene-v11-migration.test.ts`.
 */

describe('v11 strict: width у rect/ellipse/polygon/замкнутой arc', () => {
  it('SCENE_SCHEMA_VERSION = 11, лимиты 0.1…2', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(12);
    expect(SCENE_LIMITS.strokeWidthMin).toBe(0.1);
    expect(SCENE_LIMITS.strokeWidthMax).toBe(2);
  });

  it.each([
    ['rect', rect, 'rect'],
    ['ellipse', ellipse, 'ellipse'],
    ['polygon', polygon, 'polygon'],
    ['closed arc', closedArc, 'arc'],
  ])(
    '%s: границы 0.1 и 2 приняты, вне диапазона — ошибка',
    (_name, make, kind) => {
      for (const width of [0.1, 0.37, 1.25, 2]) {
        expect(parsePrimitive(make({ width }))).toMatchObject({ width });
      }
      for (const width of [0, 0.05, 2.05, 99, -1]) {
        expect(
          errorOf(() => parsePrimitive(make({ width }))),
          `${kind}.width=${width}`,
        ).toBe(
          `${kind}.width must be ${SCENE_LIMITS.strokeWidthMin}…${SCENE_LIMITS.strokeWidthMax}`,
        );
      }
      for (const width of [NaN, Infinity, '0.5', null, true, [0.5]]) {
        expect(() => parsePrimitive(make({ width }))).toThrow(
          `${kind}.width must be 0.1…2`,
        );
      }
    },
  );

  it('polyline/открытая arc/path: правила прежние, ошибки те же', () => {
    const polyline = {
      id: 'sp_0000000005',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
      ],
    };
    expect(parsePrimitive({ ...polyline, width: 0.5 })).toMatchObject({
      width: 0.5,
    });
    expect(() => parsePrimitive({ ...polyline, width: 0.05 })).toThrow(
      'polyline.width must be 0.1…2',
    );
    expect(() =>
      parsePrimitive({ ...closedArc({ closed: false }), width: 2.5 }),
    ).toThrow('arc.width must be 0.1…2');
    expect(
      parsePrimitive({
        id: 'sp_0000000006',
        kind: 'path',
        role: 'wall',
        opacity: 1,
        fillRule: 'evenodd',
        width: 0.4,
        contours: [
          {
            closed: true,
            start: { x: 2, y: 2 },
            segments: [
              { type: 'L', x: 10, y: 2 },
              { type: 'L', x: 10, y: 10 },
              { type: 'L', x: 2, y: 10 },
            ],
          },
        ],

        wallMode: 'line',
      }),
    ).toMatchObject({ width: 0.4 });
  });

  it('PATCH принимает width новых фигур и отклоняет невалидный', () => {
    const patch = parseScenePatch(
      { primitives: [rect({ width: 0.5 }), closedArc({ width: 1.5 })] },
      GRID,
    );
    expect(
      patch.primitives?.map((item) => 'width' in item && item.width),
    ).toEqual([0.5, 1.5]);
    expect(() =>
      parseScenePatch({ primitives: [ellipse({ width: 0.01 })] }, GRID),
    ).toThrow('ellipse.width must be 0.1…2');
  });
});

describe('рендер: толщина flat и диорамы по width всех форм', () => {
  it('wallWidthCells читает width любой фигуры; без width — 0.24', () => {
    const shapes: Array<[Record<string, unknown>, number]> = [
      [rect(), 0.24],
      [ellipse(), 0.24],
      [polygon(), 0.24],
      [closedArc(), 0.24],
      [rect({ width: 0.5 }), 0.5],
      [ellipse({ width: 0.75 }), 0.75],
      [polygon({ width: 1 }), 1],
      [closedArc({ width: 1.5 }), 1.5],
    ];
    for (const [shape, expected] of shapes) {
      expect(wallWidthCells(shape as unknown as SceneShapePrimitive)).toBe(
        expected,
      );
    }
  });

  it('flat: стена/дверь/пунктир новых форм получают strokeWidth = width × 40', () => {
    const wallRect = {
      ...parsePrimitive(rect({ width: 0.5 })),
      wallMode: 'line' as const,
    };
    expect(surfaceStyle(wallRect)).toMatchObject({
      fill: 'none',
      strokeWidth: 20,
    });
    expect(
      surfaceStyle(parsePrimitive(ellipse({ role: 'door', width: 0.75 }))),
    ).toMatchObject({ fill: 'none', strokeWidth: 30 });
    // Дверь без width остаётся тоньше — 0.2 клетки (8 px).
    expect(
      surfaceStyle(parsePrimitive(ellipse({ role: 'door' }))),
    ).toMatchObject({ strokeWidth: 8 });
    // hazard пунктирен по роли: width задаёт и толщину, и шаг штриха.
    const hazard = parsePrimitive(
      polygon({ width: 0.5, dash: true, dashSpacing: 3 }),
    );
    expect(surfaceStyle(hazard)).toMatchObject({
      strokeWidth: 20,
      dashArray: '60 60',
    });
    // Закрытая заливка без обводки width не показывает; с dash — показывает.
    const floor = parsePrimitive(rect({ role: 'floor', width: 1.5 }));
    expect(surfaceStyle(floor)).toEqual({ fill: expect.any(String) });
    expect(
      surfaceStyle({ ...floor, dash: true } as SceneShapePrimitive),
    ).toMatchObject({ strokeWidth: 60, dashArray: '120 120' });
    const closedArcFloor = parsePrimitive(
      closedArc({ role: 'floor', width: 1.5 }),
    );
    expect(surfaceStyle(closedArcFloor)).toEqual({ fill: expect.any(String) });
    expect(
      surfaceStyle({
        ...parsePrimitive(closedArc({ width: 1.5 })),
        wallMode: 'line' as const,
      }),
    ).toMatchObject({ strokeWidth: 60 });
  });

  it('strokeContentPad и диорама учитывают width новых форм', () => {
    const wide: SceneShapePrimitive = {
      ...parsePrimitive(rect({ width: 1.5 })),
      wallMode: 'line',
    };
    expect(strokeContentPad(wide)).toBeGreaterThan(0);
    expect(
      strokeContentPad({
        ...parsePrimitive(rect()),
        wallMode: 'line' as const,
      }),
    ).toBe(0);
    // Диорама: куб вершины (4;4) шириной 1.5 имеет угол на половине 0.75.
    const model = {
      id: 'sc_AAAAAAAAAA',
      name: 'Толстые',
      grid: GRID,
      background: 'stone-dark' as const,
      texture: 'off' as const,
      rev: 1,
      tokens: [],
      primitives: [wide],
    };
    const wall = dioramaObjects(model).find(
      (object): object is DioramaWallObject =>
        object.kind === 'wall' && object.id === 'cube:4000:4000',
    )!;
    const expected = isoProject(4 - 0.75, 4 - 0.75, 1);
    expect(
      wall.faces.some((face) =>
        face.points.some(
          (corner) =>
            Math.abs(corner.x - expected.x) < 0.011 &&
            Math.abs(corner.y - expected.y) < 0.011,
        ),
      ),
    ).toBe(true);
    // Без width та же вершина даёт половину 0.12, а не 0.75.
    const plain = dioramaObjects({
      ...model,
      primitives: [{ ...parsePrimitive(rect()), wallMode: 'line' as const }],
    }).find(
      (object): object is DioramaWallObject =>
        object.kind === 'wall' && object.id === 'cube:4000:4000',
    )!;
    const narrow = isoProject(4 - 0.75, 4 - 0.75, 1);
    expect(
      plain.faces.some((face) =>
        face.points.some(
          (corner) =>
            Math.abs(corner.x - narrow.x) < 0.011 &&
            Math.abs(corner.y - narrow.y) < 0.011,
        ),
      ),
    ).toBe(false);
  });
});
