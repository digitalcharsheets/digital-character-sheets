import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  SCENE_PALETTE,
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SURFACE STYLE PARITY (FLAT / DIORAMA) ───────────────────────
 * Оба рендерера берут стиль из `surfaceStyle`. Проверяем на одних и тех же
 * примитивах: polyline door/hazard пунктирны в flat и диораме, decor-пунктир
 * обводится цветом decor, wall уважает custom dash (кроме экструдированной
 * wall-полилинии в диораме — она сплошная по построению).
 */

const SCENE: SceneRenderModel = toRenderModelFromRecord(
  makeTestScene({
    primitives: [
      {
        id: 'sp_door_line',
        kind: 'polyline',
        role: 'door',
        opacity: 1,
        width: 0.5,
        points: [
          { x: 1, y: 1 },
          { x: 3, y: 1 },
        ],
      },
      {
        id: 'sp_hazard_line',
        kind: 'polyline',
        role: 'hazard',
        opacity: 1,
        width: 0.5,
        points: [
          { x: 1, y: 3 },
          { x: 3, y: 3 },
        ],
      },
      {
        id: 'sp_decor_dash',
        kind: 'rect',
        role: 'decor',
        opacity: 1,
        x: 5,
        y: 1,
        w: 2,
        h: 2,
        dash: true,
      },
      {
        id: 'sp_decor_line',
        kind: 'polyline',
        role: 'decor',
        opacity: 1,
        width: 0.4,
        points: [
          { x: 5, y: 5 },
          { x: 7, y: 5 },
        ],
      },
      {
        id: 'sp_wall_line',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        width: 0.5,
        dash: true,
        dashSpacing: 3,
        points: [
          { x: 9, y: 1 },
          { x: 11, y: 1 },
        ],
      },
      {
        id: 'sp_wall_rect',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 9,
        y: 5,
        w: 2,
        h: 1,
        dash: true,
        dashSpacing: 3,
      },
      {
        id: 'sp_wall_plain',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 13,
        y: 5,
        w: 2,
        h: 1,
      },
      {
        id: 'sp_decor_plain',
        kind: 'ellipse',
        role: 'decor',
        opacity: 1,
        cx: 15,
        cy: 10,
        rx: 1,
        ry: 1,
      },
    ],
  }),
);

function flat(primitives: ScenePrimitive[]): string {
  const model = toRenderModelFromRecord(makeTestScene({ primitives }));
  return renderToStaticMarkup(createElement(SceneSvg, { scene: model }));
}

function diorama(): string {
  return renderToStaticMarkup(createElement(DioramaSvg, { scene: SCENE }));
}

/** Фрагмент разметки от маркера до закрывающего `</g>` его группы. */
function block(markup: string, marker: string): string {
  const start = markup.indexOf(marker);
  if (start < 0) throw new Error(`фрагмент ${marker} не найден`);
  const end = markup.indexOf('</g>', start);
  if (end < 0) throw new Error(`закрытие ${marker} не найдено`);
  return markup.slice(start, end + 4);
}

function flatBlock(id: string): string {
  return block(
    flat(SCENE.primitives as ScenePrimitive[]),
    `data-primitive-id="${id}"`,
  );
}

describe('surface style: плоская карта', () => {
  it('polyline door и hazard пунктирны, wall-полилиния уважает custom dash', () => {
    const door = flatBlock('sp_door_line');
    expect(door).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(door).toContain('stroke-width="20"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');

    const hazard = flatBlock('sp_hazard_line');
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-width="20"');
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');

    const wall = flatBlock('sp_wall_line');
    expect(wall).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wall).toContain('stroke-width="20"');
    // 20 × dashSpacing 3.
    expect(wall).toContain('stroke-dasharray="60 60"');
  });

  it('decor-пунктир и decor-полилиния обводятся цветом decor', () => {
    const decorDash = flatBlock('sp_decor_dash');
    expect(decorDash).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain('stroke-dasharray="19.2 19.2"');

    const decorLine = flatBlock('sp_decor_line');
    expect(decorLine).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorLine).toContain('stroke-width="16"');
    expect(decorLine).not.toContain('stroke-dasharray');
  });

  it('wall без dash сплошной; пользовательский dash у wall-rect работает', () => {
    const plain = flatBlock('sp_wall_plain');
    expect(plain).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(plain).not.toContain('stroke-dasharray');

    const dashed = flatBlock('sp_wall_rect');
    expect(dashed).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    // 9.6 × dashSpacing 3.
    expect(dashed).toContain('stroke-dasharray="28.8 28.8"');

    const decorPlain = flatBlock('sp_decor_plain');
    expect(decorPlain).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorPlain).not.toContain('stroke="');
  });
});

describe('surface style: диорама', () => {
  it('polyline door/hazard пунктирны, decor — цветом decor, wall-rect уважает dash', () => {
    const markup = diorama();

    const door = block(markup, 'data-primitive-id="sp_door_line"');
    expect(door).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(door).toContain('stroke-width="20"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');

    const hazard = block(markup, 'data-primitive-id="sp_hazard_line"');
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');

    const decorDash = block(markup, 'data-primitive-id="sp_decor_dash"');
    expect(decorDash).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain('stroke-dasharray="19.2 19.2"');

    const decorLine = block(markup, 'data-primitive-id="sp_decor_line"');
    expect(decorLine).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorLine).toContain('stroke-width="16"');
    expect(decorLine).not.toContain('stroke-dasharray');

    const wallRect = block(markup, 'data-primitive-id="sp_wall_rect"');
    expect(wallRect).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wallRect).toContain('stroke-dasharray="28.8 28.8"');

    const wallPlain = block(markup, 'data-primitive-id="sp_wall_plain"');
    expect(wallPlain).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wallPlain).not.toContain('stroke-dasharray');

    const decorPlain = block(markup, 'data-primitive-id="sp_decor_plain"');
    expect(decorPlain).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorPlain).not.toContain('stroke="');
  });

  it('экструдированная wall-полилиния остаётся сплошной (dash на экструзии не выразить)', () => {
    const markup = diorama();
    // Стена-полилиния не попадает в плоский слой, а её грани залиты цветом.
    expect(markup).not.toContain('data-primitive-id="sp_wall_line"');
    const wall = block(markup, 'data-wall-id="sp_wall_line:s0"');
    expect(wall).toContain('data-wall-face="top"');
    expect(wall).not.toContain('stroke-dasharray');
  });
});
