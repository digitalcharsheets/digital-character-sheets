import { describe, expect, it } from 'vitest';

import {
  dioramaContentBounds,
  dioramaViewBox,
  fitViewBox,
  flatContentBounds,
  parseSceneValue,
  toRenderModelFromRecord,
  unionFitBounds,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { ARENA_RECORD } from '@tests/support/scene-arena';
import { makeTestScene } from '@tests/support/scene-fixtures';
import { OCCLUSION_RECORD } from '@tests/support/scene-occlusion';
import { TEXTURE_SHOWCASE_RECORD } from '@tests/support/scene-texture';

/**
 * ─── LANDMARK: FIT VIEW EXAMPLES (§4.1) ───────────────────────────────────
 * Фактические замеры авто-кадра на фикстурах (ТВ, 4:3-контейнер, маржа
 * 40 px + safety pad 6 px). Зум — во сколько раз контент крупнее относительно
 * прежнего полного кадра: отношение масштабов вписывания старого и нового
 * viewBox в один и тот же 4:3-контейнер.
 * Плоский ТВ: sparse 2,89×, Arena 0,95×, Occlusion 0,84×, Texture 0,86×.
 * Диорама (фактическая проекция, вариант A): sparse 3,33×, Arena 1,41×,
 * Occlusion 0,94×, Texture 1,07×.
 */

const CELL = 40;
const TV_ASPECT = 4 / 3;
const MIN_MARGIN = 40 + 6;

function sparseModel(): SceneRenderModel {
  const primitives: ScenePrimitive[] = [
    {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 9,
      y: 9,
      w: 6,
      h: 6,
    },
  ];
  const tokens: SceneToken[] = [
    {
      id: 'tk_1',
      kind: 'pc',
      label: 'Mira Voss',
      x: 11,
      y: 11,
      size: 1,
      visible: true,
      showHp: true,
    },
  ];
  return toRenderModelFromRecord(
    makeTestScene({
      grid: { cols: 24, rows: 24, unit: 'ft', size: 5 },
      primitives,
      tokens,
    }),
  );
}

const sparse = sparseModel();
const arena = toRenderModelFromRecord(
  parseSceneValue(ARENA_RECORD, new Set(), true),
);
const occlusion = toRenderModelFromRecord(
  parseSceneValue(OCCLUSION_RECORD, new Set(), true),
);
const texture = toRenderModelFromRecord(
  parseSceneValue(TEXTURE_SHOWCASE_RECORD, new Set(), true),
);

function parseViewBox(viewBox: string): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const [x, y, w, h] = viewBox.split(' ').map(Number);
  return { x, y, w, h };
}

/** Масштаб вписывания кадра в 4:3-контейнер (высота контейнера = 1). */
function tvScale(width: number, height: number): number {
  return Math.min(TV_ASPECT / width, 1 / height);
}

/** Зум контента: масштаб нового кадра / масштаб старого полного кадра. */
function zoom(oldWidth: number, oldHeight: number, newViewBox: string): number {
  const frame = parseViewBox(newViewBox);
  return tvScale(frame.w, frame.h) / tvScale(oldWidth, oldHeight);
}

function expectFrameCovers(
  viewBox: string,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): void {
  const frame = parseViewBox(viewBox);
  // Округление viewBox до сотых может «съесть» ≤0,01 px от поля.
  expect(frame.x).toBeLessThanOrEqual(bounds.minX - MIN_MARGIN + 0.011);
  expect(frame.y).toBeLessThanOrEqual(bounds.minY - MIN_MARGIN + 0.011);
  expect(frame.x + frame.w).toBeGreaterThanOrEqual(
    bounds.maxX + MIN_MARGIN - 0.011,
  );
  expect(frame.y + frame.h).toBeGreaterThanOrEqual(
    bounds.maxY + MIN_MARGIN - 0.011,
  );
}

describe('§4.1: плоский ТВ (4:3, маржа 40 px)', () => {
  const cases: Array<{
    name: string;
    scene: SceneRenderModel;
    width: number;
    height: number;
    zoom: number;
  }> = [
    {
      name: 'sparse 24×24 (контент 6×6)',
      scene: sparse,
      width: 24 * CELL,
      height: 24 * CELL,
      zoom: 2.89,
    },
    {
      name: 'Arena 24×24',
      scene: arena,
      width: 24 * CELL,
      height: 24 * CELL,
      zoom: 0.95,
    },
    {
      name: 'Occlusion 16×12',
      scene: occlusion,
      width: 16 * CELL,
      height: 12 * CELL,
      zoom: 0.84,
    },
    {
      name: 'Texture showcase 16×12',
      scene: texture,
      width: 16 * CELL,
      height: 12 * CELL,
      zoom: 0.86,
    },
  ];

  it.each(cases)('$name: кадр 4:3, поля ≥46 px, зум', (entry) => {
    const bounds = flatContentBounds(entry.scene);
    const content = unionFitBounds(bounds.static, bounds.dynamic)!;
    const viewBox = fitViewBox({ bounds: content, fitAspect: TV_ASPECT });
    expect(viewBox).not.toBeNull();
    const frame = parseViewBox(viewBox!);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    expectFrameCovers(viewBox!, content);
    expect(zoom(entry.width, entry.height, viewBox!)).toBeCloseTo(
      entry.zoom,
      2,
    );
  });

  it('Arena: плоский контент 920×920 (весь размах арены)', () => {
    const staticBounds = flatContentBounds(arena).static!;
    expect(staticBounds.maxX - staticBounds.minX).toBeCloseTo(920, 1);
    expect(staticBounds.maxY - staticBounds.minY).toBeCloseTo(920, 1);
  });
});

describe('§4.1: диорама (фактическая проекция, 4:3)', () => {
  const cases: Array<{
    name: string;
    scene: SceneRenderModel;
    zoom: number;
  }> = [
    { name: 'sparse 24×24 (контент 6×6)', scene: sparse, zoom: 3.33 },
    { name: 'Arena 24×24', scene: arena, zoom: 1.41 },
    { name: 'Occlusion 16×12', scene: occlusion, zoom: 0.94 },
    { name: 'Texture showcase 16×12', scene: texture, zoom: 1.07 },
  ];

  it.each(cases)('$name: кадр 4:3, поля ≥46 px, зум', (entry) => {
    const full = dioramaViewBox(entry.scene);
    const content = unionFitBounds(
      dioramaContentBounds(entry.scene).static,
      dioramaContentBounds(entry.scene).dynamic,
    )!;
    const viewBox = dioramaViewBox(entry.scene, {
      fit: 'content',
      fitAspect: TV_ASPECT,
    });
    const frame = parseViewBox(viewBox);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    expectFrameCovers(viewBox, content);
    const oldFrame = parseViewBox(full);
    expect(zoom(oldFrame.w, oldFrame.h, viewBox)).toBeCloseTo(entry.zoom, 2);
  });

  it('Arena: реальная проекция кольца рва уже плоского AABB (1108×640)', () => {
    const content = dioramaContentBounds(arena).static!;
    expect(content.maxX - content.minX).toBeCloseTo(1108.5, 0);
    expect(content.maxY - content.minY).toBeCloseTo(640, 0);
  });

  it('высокий контент 6×10 в 4:3 получает поля по бокам, не обрезается', () => {
    const tall = toRenderModelFromRecord(
      makeTestScene({
        grid: { cols: 24, rows: 24, unit: 'ft', size: 5 },
        primitives: [
          {
            id: 'sp_floor',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 9,
            y: 9,
            w: 6,
            h: 10,
          },
        ],
      }),
    );
    const content = unionFitBounds(
      dioramaContentBounds(tall).static,
      dioramaContentBounds(tall).dynamic,
    )!;
    const viewBox = dioramaViewBox(tall, {
      fit: 'content',
      fitAspect: TV_ASPECT,
    });
    const frame = parseViewBox(viewBox);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    expectFrameCovers(viewBox, content);
    // 4:3 применяется и к высокой сцене: высота кадра добирается до аспекта.
    expect(frame.h).toBeGreaterThan(content.maxY - content.minY + 132);
  });
});
