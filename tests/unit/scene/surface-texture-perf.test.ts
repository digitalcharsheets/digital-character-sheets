import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import {
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneTexture,
} from '@/lib/scene';

import {
  pathPrimitive,
  point,
  polygonContour,
} from '@tests/support/curve-render-shapes';
import {
  ellipsePrimitive as affineEllipsePrimitive,
  polygonPrimitive as affinePolygonPrimitive,
  polylinePrimitive as affinePolylinePrimitive,
  rectPrimitive as affineRectPrimitive,
} from '@tests/support/scene-affine-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SURFACE TEXTURE PERF ───────────────────────────────────────
 * Бюджет рендера фактур: 300 примитивов плоской карты и скоса с `off`,
 * `soft` и `strong`. Паттерны статичны и добавляют фиксированное число узлов
 * в `<defs>`, поэтому рост времени должен быть небольшим; порог ловит
 * регрессию, когда паттерны начинают пересобираться на каждую фигуру или
 * размножаться по разметке. Медианы печатаются в лог для сравнения прогонов.
 */

const PRIMITIVES = 300;
const RUNS = 5;
const WARMUP = 2;
/** Порог медианы на один рендер, мс: запас на шумный CI при 300 фигурах. */
const MEDIAN_LIMIT_MS = 500;

const ROLES = ['floor', 'water', 'hazard', 'decor', 'wall', 'door'] as const;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Детерминированная плотная сцена: все роли, пять видов фигур, 24×16. */
function densePrimitives(count = PRIMITIVES): ScenePrimitive[] {
  const primitives: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = round(((index % 20) + 0.2) * 1.1);
    const y = round((Math.floor(index / 20) + 0.2) * 1);
    const role = ROLES[index % ROLES.length];
    const id = `sp_perf_${index}`;
    if (index % 5 === 0) {
      primitives.push(affineRectPrimitive({ id, role, x, y, w: 0.9, h: 0.7 }));
    } else if (index % 5 === 1) {
      primitives.push(
        affineEllipsePrimitive({
          id,
          role,
          cx: x + 0.45,
          cy: y + 0.35,
          rx: 0.4,
          ry: 0.3,
        }),
      );
    } else if (index % 5 === 2) {
      primitives.push(
        affinePolygonPrimitive({
          id,
          role,
          points: [
            { x, y },
            { x: x + 0.9, y },
            { x: x + 0.45, y: y + 0.7 },
          ],
          holes: [],
        }),
      );
    } else if (index % 5 === 3) {
      primitives.push(
        affinePolylinePrimitive({
          id,
          role,
          points: [
            { x, y },
            { x: x + 0.9, y: y + 0.7 },
          ],
        }),
      );
    } else {
      primitives.push(
        pathPrimitive(
          id,
          [
            polygonContour([
              point(x, y),
              point(x + 0.9, y),
              point(x + 0.9, y + 0.7),
              point(x, y + 0.7),
            ]),
          ],
          { role },
        ),
      );
    }
  }
  return primitives;
}

function modelFor(
  texture: SceneTexture,
  primitives: ScenePrimitive[],
): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({ primitives, texture, name: 'Perf' }),
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

function measure(
  scene: SceneRenderModel,
  view: 'flat' | 'skew',
): { median: number; samples: number[] } {
  const render = () =>
    renderToStaticMarkup(createElement(SceneSvg, { scene, view }));
  for (let index = 0; index < WARMUP; index += 1) render();
  const samples: number[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const started = performance.now();
    render();
    samples.push(performance.now() - started);
  }
  return { median: median(samples), samples };
}

describe('surface-texture: перформанс 300 примитивов', () => {
  it('flat/skew с soft и strong укладываются в бюджет рендера', () => {
    const primitives = densePrimitives();
    expect(primitives).toHaveLength(PRIMITIVES);
    for (const view of ['flat', 'skew'] as const) {
      for (const texture of ['off', 'soft', 'strong'] as const) {
        const scene = modelFor(texture, primitives);
        const { median: medianMs } = measure(scene, view);
        console.log(
          `[surface-texture-perf] ${view}/${texture}: медиана ${medianMs.toFixed(1)} мс`,
        );
        expect(medianMs, `${view}/${texture}`).toBeLessThan(MEDIAN_LIMIT_MS);
      }
    }
  });

  it('фактура добавляет паттерны и ссылки, но не раздувает фигуры', () => {
    const primitives = densePrimitives();
    const off = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: modelFor('off', primitives),
      }),
    );
    const strong = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: modelFor('strong', primitives),
      }),
    );
    expect(off).not.toContain('-tex-');
    expect(strong).toContain('-tex-floor');
    expect(strong).toContain('-tex-wall');
    const patternCount = (markup: string) =>
      (markup.match(/<pattern /gu) ?? []).length;
    expect(patternCount(off)).toBe(1);
    expect(patternCount(strong)).toBeGreaterThan(1);
    // Разметка растёт только на defs и подмену fill, а не на копии фигур.
    const offShapes = (
      off.match(/<(?:rect|ellipse|polygon|polyline|path)\b/gu) ?? []
    ).length;
    const strongShapes = (
      strong.match(/<(?:rect|ellipse|polygon|polyline|path)\b/gu) ?? []
    ).length;
    expect(strongShapes - offShapes).toBeLessThan(PRIMITIVES);
  });
});
