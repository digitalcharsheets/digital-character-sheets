import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import { SKEW_MATRIX, skewViewBox, toRenderModelFromRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

const COS30 = Math.cos(Math.PI / 6);

describe('скос (третье представление ТВ)', () => {
  it('viewBox охватывает наклонённую карту с маржой', () => {
    const [x, y, width, height] = skewViewBox(960, 640, 28)
      .split(' ')
      .map(Number);
    const corners = [
      [0, 0],
      [960, 0],
      [960, 640],
      [0, 640],
    ].map(([cx, cy]) => ({ x: (cx - cy) * COS30, y: (cx + cy) * 0.5 }));
    const minX = Math.min(...corners.map((point) => point.x)) - 28;
    const maxX = Math.max(...corners.map((point) => point.x)) + 28;
    const minY = Math.min(...corners.map((point) => point.y)) - 28;
    const maxY = Math.max(...corners.map((point) => point.y)) + 28;
    expect(x).toBeCloseTo(minX, 1);
    expect(y).toBeCloseTo(minY, 1);
    expect(width).toBeCloseTo(maxX - minX, 1);
    expect(height).toBeCloseTo(maxY - minY, 1);
    // Наклонённая карта шире плоской (24×16 → 960 px) из-за диагонали.
    expect(width).toBeGreaterThan(960);
    expect(height).toBeGreaterThan(640);
  });

  it('матрица — тот же скос 30°, что в макете', () => {
    expect(SKEW_MATRIX).toBe('matrix(0.866 0.5 -0.866 0.5 0 0)');
  });

  it('SceneSvg в режиме skew наклоняет всю карту, включая токены и подписи', () => {
    const scene = toRenderModelFromRecord(
      makeTestScene({
        primitives: [
          {
            id: 'sp_floor',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 1,
            y: 1,
            w: 5,
            h: 4,
            label: 'Hall',
          },
          {
            id: 'sp_wall',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 2, y: 2 },
              { x: 6, y: 2 },
            ],
          },
        ],
        tokens: [
          {
            id: 'tk_1',
            kind: 'pc',
            label: 'Mira Voss',
            x: 4,
            y: 4,
            size: 1,
            visible: true,
            showHp: true,
          },
        ],
      }),
    );
    const skew = renderToStaticMarkup(
      createElement(SceneSvg, { scene, view: 'skew' }),
    );
    expect(skew).toContain('data-view="skew"');
    expect(skew).toContain(`transform="${SKEW_MATRIX}"`);
    expect(skew).toContain('data-primitive-id="sp_wall"');
    expect(skew).toContain('data-token-id="tk_1"');
    expect(skew).toContain('>Mira Voss</text>');
    expect(skew).not.toContain('viewBox="0 0 960 640"');

    // Плоский вид остаётся прежним: без матрицы и с исходным viewBox.
    const flat = renderToStaticMarkup(
      createElement(SceneSvg, { scene, view: 'flat' }),
    );
    expect(flat).toContain('data-view="flat"');
    expect(flat).not.toContain(SKEW_MATRIX);
    expect(flat).toContain('viewBox="0 0 960 640"');
  });
});
