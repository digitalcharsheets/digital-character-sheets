import { describe, expect, it } from 'vitest';

import { SCENE_PALETTE } from '@/lib/scene';

import {
  AFFINE_PIVOT,
  arcShape,
  blockOf,
  dOf,
  lineD,
  openLineContour,
  polylineShape,
  rectShape,
  rotateMatrix,
  scaleMatrix,
  squareContour,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: AFFINE RENDER STYLES ───────────────────────────────────────
 * Матрица меняет только геометрию: толщина `width`, пунктир (`dash`/
 * `dashSpacing` и ролевой), прозрачность и evenodd-слои остаются в единицах
 * viewBox. Стили берутся из того же `surfaceStyle`/`pathSurfaceLayers`, что и
 * у identity-фигур, поэтому стена/дверь/вода выглядят одинаково в обоих
 * путях рендера.
 */

describe('SceneSvg: толщина, пунктир и прозрачность не масштабируются', () => {
  it('polyline с width 0.6 под масштабом 2: stroke-width 24, шаг 3×24', () => {
    const block = blockOf(
      polylineShape(scaleMatrix(2, 2, { x: 4, y: 3 }), {
        width: 0.6,
        dash: true,
        dashSpacing: 3,
        opacity: 0.5,
      }),
    );
    // Масштаб 2 вокруг (4;3): (2;2)→(0;1), (6;2)→(8;1), (8;6)→(12;9).
    expect(dOf(block)).toBe(
      lineD([
        { x: 0, y: 1 },
        { x: 8, y: 1 },
        { x: 12, y: 9 },
      ]),
    );
    expect(block).toContain('stroke-width="24"');
    expect(block).toContain('stroke-dasharray="72 72"');
    expect(block).toContain('opacity="0.5"');
  });

  it('заливка с пунктиром под масштабом 2: 0.24 клетки = 9.6 px, шаг 2×', () => {
    const block = blockOf(
      rectShape(scaleMatrix(2, 2, AFFINE_PIVOT), {
        dash: true,
        dashSpacing: 2,
        opacity: 0.4,
      }),
    );
    expect(block).toContain('stroke-width="9.6"');
    expect(block).toContain('stroke-dasharray="19.2 19.2"');
    expect(block).toContain('opacity="0.4"');
    expect(block).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(block).toContain(`stroke="${SCENE_PALETTE.floor}"`);
  });

  it('открытая дуга с width 0.6 под масштабом 2: толщина остаётся 24 px', () => {
    const block = blockOf(
      arcShape(scaleMatrix(2, 2, { x: 8, y: 8 }), { width: 0.6 }),
    );
    expect(block).toContain('stroke-width="24"');
    expect(block).toContain('fill="none"');
    expect(block).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
  });
});

describe('SceneSvg: роли и слои под матрицей', () => {
  it('wall-полилиния с матрицей — stroke-only ролью, без заливки и Z', () => {
    const block = blockOf(
      polylineShape(rotateMatrix(30, { x: 4, y: 4 }), { role: 'wall' }),
    );
    expect(block).toContain('fill="none"');
    expect(block).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(block).toContain('stroke-width="9.6"');
    expect(dOf(block)).not.toContain('Z');
    expect(block).not.toContain('stroke-dasharray');
  });

  it('замкнутая дуга-дверь с матрицей — stroke-only и ролевой пунктир', () => {
    const block = blockOf(
      arcShape(scaleMatrix(2, 2, { x: 8, y: 8 }), {
        closed: true,
        role: 'door',
      }),
    );
    expect(block).toContain('fill="none"');
    expect(block).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(block).toContain('stroke-width="9.6"');
    // Ролевой пунктир — в пикселях viewBox, а не в клетках образа.
    expect(block).toContain('stroke-dasharray="7.2 5.6"');
    expect(dOf(block)).toContain(' Z');
    expect(dOf(block)).not.toContain(' C ');
  });

  it('wall-путь с матрицей: один stroke-only слой на все контуры', () => {
    const block = blockOf({
      id: 'sp_WP',
      kind: 'path',
      role: 'wall',
      wallMode: 'line',
      fillRule: 'evenodd',
      opacity: 1,
      contours: [
        squareContour(2, 2, 4),
        openLineContour([
          { x: 8, y: 2 },
          { x: 10, y: 4 },
        ]),
      ],
      matrix: rotateMatrix(90, { x: 5, y: 5 }),
    });
    // wall — единый stroke-only слой: оба контура в одном `<path>`, даже
    // если один замкнут, а другой открыт.
    expect(block.match(/<path /gu)).toHaveLength(1);
    expect(block).toContain('fill="none"');
    expect(block).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(dOf(block)).toContain(' Z ');
    // fill-rule остаётся на пути, как и у identity-ветки: заливки нет из-за
    // `fill: none`, правило не мешает.
    expect(block).toContain('fill-rule="evenodd"');
  });

  it('вода с матрицей: дажеodd-заливка без обводки', () => {
    const block = blockOf(
      rectShape(scaleMatrix(3, 1, { x: 7, y: 5.5 }), {
        role: 'water',
        opacity: 0.7,
      }),
    );
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.water}"`);
    expect(block).not.toContain('stroke="');
    expect(block).toContain('opacity="0.7"');
  });
});
