import { describe, expect, it } from 'vitest';

import {
  DIORAMA_WALL_DASH_STROKE,
  isoProject,
  surfaceStyle,
  wallWidthCells,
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
 * ─── LANDMARK: DIORAMA WALL WIDTH / DASH ──────────────────────────────────
 * R-11: `width` задаёт толщину призмы, `dash`/`dashSpacing` — пунктир видимых
 * кромок диорамы. Один расчёт с плоской картой (`wallWidthCells`/
 * `wallDashArray`), поэтому толщина и ритм штриха совпадают; `width` не
 * масштабируется матрицей. Здесь — толщина всех wall-форм, геометрия кромок
 * открытой стены и шаг пунктира; D68/D69, фактуры и замер — в
 * `diorama-wall-dash-render.test.ts`.
 */

describe('ширина стены: диорама и flat согласованы', () => {
  it('закрытая path-стена: width 0.4 толще 0.24; без width — прежние 0.24', () => {
    const wide = wallOf([closedPath('sp_path_wide', 0.4)], 'cube:2000:2000');
    expect(hasCorner(wide, 1.8, 1.8), 'половина 0.2').toBe(true);
    expect(hasCorner(wide, 1.88, 1.88)).toBe(false);

    const narrow = wallOf(
      [closedPath('sp_path_narrow', 0.24)],
      'cube:2000:2000',
    );
    expect(hasCorner(narrow, 1.88, 1.88), 'половина 0.12').toBe(true);
    expect(hasCorner(narrow, 1.8, 1.8)).toBe(false);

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
      { role: 'wall' },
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

  it('rect, ellipse, polygon и замкнутая arc: только 0.24 — width схема им не хранит', () => {
    // Схема запрещает width у rect/ellipse/polygon/замкнутой arc, поэтому
    // рендер не расходится со схемой: даже если поле кто-то положит в
    // модель, толщина остаётся дефолтной 0.24 и в flat, и в диораме.
    const forcedRect = Object.assign({ ...WALL_RECT }, { width: 0.5 });
    const forcedArc = Object.assign(
      {
        ...arcPrimitive(
          'sp_arc_closed',
          { cx: 8, cy: 8, rx: 4, ry: 2, start: 180, end: 360 },
          { closed: true },
        ),
      },
      { width: 0.5 },
    );
    const cases: Array<[SceneShapePrimitive, string, number, number]> = [
      [forcedRect, 'cube:2000:2000', 1.88, 1.88],
      [forcedArc, 'cube:4000:8000', 3.88, 7.88],
    ];
    for (const [primitive, cube, x, y] of cases) {
      expect(wallWidthCells(primitive), `${primitive.id}: толщина`).toBe(0.24);
      expect(surfaceStyle(primitive).strokeWidth, `${primitive.id}: flat`).toBe(
        9.6,
      );
      const wall = wallOf([primitive], cube);
      expect(hasCorner(wall, x, y), `${primitive.id}: половина 0.12`).toBe(
        true,
      );
      expect(hasCorner(wall, x - 0.1, y - 0.1)).toBe(false);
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
