import { describe, expect, it } from 'vitest';

import {
  DIORAMA_WALL_DASH_STROKE,
  isoProject,
  surfaceStyle,
  wallWidthCells,
  type DioramaWallObject,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  arcPrimitive,
  dioramaMarkup,
  groupBlock,
  pathPrimitive,
  point,
  polygonContour,
} from '@tests/support/curve-render-shapes';
import {
  closedPath,
  dashArray,
  hasCorner,
  hasEdge,
  OPEN_WALL,
  WALL_RECT,
  wallOf,
} from '@tests/support/scene-wall-style';

/**
 * Есть ли у стены вершина верхней грани рядом с мировой точкой `(x; y)`:
 * miter-клинья кривых считаются от сэмплов, поэтому их точка отличается от
 * идеальной на доли пикселя; допуск — 0,12 px viewBox.
 */
function hasCornerNear(
  wall: DioramaWallObject,
  x: number,
  y: number,
  tolerance = 0.12,
): boolean {
  const expected = isoProject(x, y, 1);
  return wall.faces.some((face) =>
    face.points.some(
      (corner) =>
        Math.hypot(corner.x - expected.x, corner.y - expected.y) <= tolerance,
    ),
  );
}

/**
 * ─── LANDMARK: DIORAMA WALL WIDTH / DASH ──────────────────────────────────
 * R-11: `width` задаёт толщину призмы, `dash`/`dashSpacing` — пунктир видимых
 * кромок диорамы. Один расчёт с плоской картой (`wallWidthCells`/
 * `wallDashArray`), поэтому толщина и ритм штриха совпадают; `width` не
 * масштабируется матрицей. Здесь — толщина всех wall-форм, геометрия кромок
 * открытой стены и шаг пунктира; перекрытия, аура, фактуры и замер — в
 * `diorama-wall-dash-render.test.ts`.
 */

describe('ширина стены: диорама и flat согласованы', () => {
  it('закрытая path-стена: width 0.4 толще 0.24; без width — прежние 0.24', () => {
    // Кубический path — гладкая кривая: в вершине (2; 2) miter-клинья на
    // половине толщины по внешней биссектрисе, а не осевой куб.
    const wide = wallOf([closedPath('sp_path_wide', 0.4)], 'join:2000:2000');
    const wideMiter = 2 - 0.2 * Math.SQRT1_2;
    expect(hasCornerNear(wide, wideMiter, wideMiter), 'половина 0.2').toBe(
      true,
    );
    expect(
      hasCornerNear(
        wide,
        2 - 0.2 * Math.SQRT1_2 - 0.08,
        2 - 0.2 * Math.SQRT1_2 - 0.08,
      ),
      'за внешним клином пусто',
    ).toBe(false);

    const narrow = wallOf(
      [closedPath('sp_path_narrow', 0.24)],
      'join:2000:2000',
    );
    const narrowMiter = 2 - 0.12 * Math.SQRT1_2;
    expect(
      hasCornerNear(narrow, narrowMiter, narrowMiter),
      'половина 0.12',
    ).toBe(true);
    expect(
      hasCornerNear(
        narrow,
        2 - 0.12 * Math.SQRT1_2 - 0.08,
        2 - 0.12 * Math.SQRT1_2 - 0.08,
      ),
      'за внешним клином пусто',
    ).toBe(false);

    // Flat: обводка замкнутой стены той же толщины, что призма.
    expect(surfaceStyle(closedPath('sp_path_wide', 0.4)).strokeWidth).toBe(16);
    expect(surfaceStyle(closedPath('sp_path_narrow', 0.24)).strokeWidth).toBe(
      9.6,
    );
  });

  it('открытая дуга: width 0.5 → половина 0.25; CSG-path без width → 0.24', () => {
    const arc: SceneShapePrimitive = arcPrimitive(
      'sp_wall_arc',
      { cx: 8, cy: 8, rx: 4, ry: 2, start: 180, end: 360 },
      { closed: false, width: 0.5 },
    );
    const arcWall = wallOf([arc], 'cube:4000:8000');
    expect(hasCorner(arcWall, 3.75, 7.75)).toBe(true);
    expect(hasCorner(arcWall, 3.88, 7.88)).toBe(false);

    // Результат CSG/ножа — замкнутый `path` без width: толщина 0.24.
    const csg = pathPrimitive(
      'sp_csg',
      [
        polygonContour([
          point(10, 2),
          point(12, 2),
          point(12, 4),
          point(10, 4),
        ]),
      ],
      { role: 'wall', wallMode: 'line' },
    );
    const csgWall = wallOf([csg], 'cube:10000:2000');
    expect(hasCorner(csgWall, 9.88, 1.88)).toBe(true);
    expect(wallWidthCells(csg)).toBe(0.24);
    expect(surfaceStyle(csg)).toEqual({
      fill: 'none',
      stroke: '#4d566c',
      strokeWidth: 9.6,
    });
  });

  it('rect, ellipse, polygon и замкнутая arc: width 0.5 → половина 0.25 в flat и диораме', () => {
    // С v11 width у всех фигур: та же толщина призмы и обводки, что у path.
    const wideRect: SceneShapePrimitive = Object.assign(
      { ...WALL_RECT },
      { width: 0.5 },
    );
    const wideEllipse: SceneShapePrimitive = {
      id: 'sp_ellipse_wall',
      kind: 'ellipse',
      role: 'wall',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 2,
      width: 0.5,

      wallMode: 'line',
    };
    const widePolygon: SceneShapePrimitive = {
      id: 'sp_polygon_wall',
      kind: 'polygon',
      role: 'wall',
      opacity: 1,
      points: [point(2, 2), point(6, 2), point(4, 5)],
      width: 0.5,

      wallMode: 'line',
    };
    const wideArc = Object.assign(
      {
        ...arcPrimitive(
          'sp_arc_closed',
          { cx: 8, cy: 8, rx: 4, ry: 2, start: 180, end: 360 },
          { closed: true },
        ),
      },
      { width: 0.5, wallMode: 'line' },
    ) as SceneShapePrimitive;
    // Точка контура и id её вершинной призмы: у прямых стен (rect, polygon) —
    // осевой куб с углом (±0.25; ±0.25); у гладкой вершины эллипса (12; 8) —
    // miter-клинья на половине толщины по нормали (+0.25; 0); у стыка дуги с
    // хордой (4; 8) угол резкий (90°), поэтому куб осевой.
    const cases: Array<[SceneShapePrimitive, string, number, number]> = [
      [wideRect, 'cube:2000:2000', 1.75, 1.75],
      [wideEllipse, 'join:12000:8000', 12.25, 8],
      [widePolygon, 'cube:2000:2000', 1.75, 1.75],
      [wideArc, 'cube:4000:8000', 3.75, 7.75],
    ];
    for (const [primitive, cube, x, y] of cases) {
      expect(wallWidthCells(primitive), `${primitive.id}: толщина`).toBe(0.5);
      expect(surfaceStyle(primitive).strokeWidth, `${primitive.id}: flat`).toBe(
        20,
      );
      const wall = wallOf([primitive], cube);
      expect(hasCornerNear(wall, x, y), `${primitive.id}: половина 0.25`).toBe(
        true,
      );
      expect(hasCorner(wall, x + 0.1, y + 0.1)).toBe(false);
    }
  });
});

describe('пунктир стены в диораме', () => {
  it('открытая стена: верх, вертикали и низ передних граней; скрытые рёбра не идут', () => {
    const wall = wallOf([OPEN_WALL], `${OPEN_WALL.id}:s0`);
    const dash = wall.dash;
    expect(dash, 'у стены с dash есть пунктир').toBeDefined();
    expect(dash!.dashArray).toBe('28.8 28.8');
    expect(dash!.strokeWidth).toBe(DIORAMA_WALL_DASH_STROKE);
    expect(dash!.edges).toHaveLength(9);

    const at = (x: number, y: number, z: number) => isoProject(x, y, z);
    // Верх (z = 1): все четыре ребра.
    expect(hasEdge(dash!.edges, at(0, -0.12, 1), at(4, -0.12, 1))).toBe(true);
    expect(hasEdge(dash!.edges, at(4, -0.12, 1), at(4, 0.12, 1))).toBe(true);
    expect(hasEdge(dash!.edges, at(4, 0.12, 1), at(0, 0.12, 1))).toBe(true);
    expect(hasEdge(dash!.edges, at(0, 0.12, 1), at(0, -0.12, 1))).toBe(true);
    // Вертикали передних граней.
    expect(hasEdge(dash!.edges, at(4, -0.12, 1), at(4, -0.12, 0))).toBe(true);
    expect(hasEdge(dash!.edges, at(4, 0.12, 1), at(4, 0.12, 0))).toBe(true);
    expect(hasEdge(dash!.edges, at(0, 0.12, 1), at(0, 0.12, 0))).toBe(true);
    // Нижние рёбра видимых граней (y = +0.12 и торец x = 4).
    expect(hasEdge(dash!.edges, at(4, 0.12, 0), at(0, 0.12, 0))).toBe(true);
    expect(hasEdge(dash!.edges, at(4, -0.12, 0), at(4, 0.12, 0))).toBe(true);
    // Скрытые стороны: низ дальней грани (y = −0.12) и дальний торец (x = 0).
    expect(hasEdge(dash!.edges, at(0, -0.12, 0), at(4, -0.12, 0))).toBe(false);
    expect(hasEdge(dash!.edges, at(0, -0.12, 0), at(0, 0.12, 0))).toBe(false);

    // Разметка: один `<path data-wall-dash>` в группе стены, без заливки.
    const markup = dioramaMarkup([OPEN_WALL]);
    const group = groupBlock(markup, `data-wall-id="${OPEN_WALL.id}:s0"`);
    expect(group).toContain('data-wall-dash="true"');
    expect(group).toContain('stroke-dasharray="28.8 28.8"');
    expect(group).toContain('stroke-width="4"');
    expect(group).toContain('fill="none"');
    expect(group).toContain('data-wall-face="top"');
  });

  it('dashSpacing действует только при dash: true; шаг считается от width', () => {
    expect(dashArray({ ...OPEN_WALL, dashSpacing: 2 })).toBe('19.2 19.2');
    expect(dashArray({ ...OPEN_WALL, width: 0.5, dashSpacing: 2 })).toBe(
      '40 40',
    );
    expect(dashArray({ ...OPEN_WALL, width: 0.5, dashSpacing: 5 })).toBe(
      '100 100',
    );
    // Дробная толщина: шаг диорамы совпадает с flat до сотых (округление
    // толщины одинаковое), а не расходится на 0.01.
    const odd = { ...OPEN_WALL, width: 0.1234, dashSpacing: 3 };
    expect(dashArray(odd)).toBe('14.82 14.82');
    expect(dashArray(odd)).toBe(surfaceStyle(odd).dashArray);

    const noDash = { ...OPEN_WALL, dash: false, dashSpacing: 5 };
    expect(wallOf([noDash], `${noDash.id}:s0`).dash).toBeUndefined();
    const plain: SceneShapePrimitive = {
      ...OPEN_WALL,
      dash: undefined,
      dashSpacing: undefined,
    };
    const group = groupBlock(
      dioramaMarkup([noDash]),
      `data-wall-id="${OPEN_WALL.id}:s0"`,
    );
    expect(group).not.toContain('data-wall-dash');
    expect(group).not.toContain('stroke-dasharray');
    expect(dioramaMarkup([noDash])).toBe(dioramaMarkup([plain]));
  });
});
