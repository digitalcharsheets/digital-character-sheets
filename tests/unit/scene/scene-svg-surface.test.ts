import { describe, expect, it } from 'vitest';

import {
  SCENE_PALETTE,
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderModel,
} from '@/lib/scene';

import {
  dioramaMarkup,
  flatMarkup,
  groupBlock,
  primitiveBlock,
} from '@tests/support/curve-render-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SURFACE STYLE PARITY (FLAT / DIORAMA) ───────────────────────
 * Оба рендерера берут стиль из `surfaceStyle`. Проверяем на одних и тех же
 * примитивах: polyline door/hazard пунктирны в flat и диораме, decor-пунктир
 * обводится цветом decor. Wall уважает custom dash в обоих рендерах: в
 * плоской карте это обводка, в диораме — пунктир видимых кромок с тем же
 * шагом (`width` × `dashSpacing`), поэтому ритм flat и диорамы совпадает.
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

        wallMode: 'line',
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

        wallMode: 'line',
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

const scenePrimitives = SCENE.primitives as ScenePrimitive[];

const flatBlock = (id: string) =>
  primitiveBlock(flatMarkup(scenePrimitives), id);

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
  it('polyline door/hazard пунктирны, decor — цветом decor; стены не плоские', () => {
    const markup = dioramaMarkup(scenePrimitives);

    const door = primitiveBlock(markup, 'sp_door_line');
    expect(door).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(door).toContain('stroke-width="20"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');

    const hazard = primitiveBlock(markup, 'sp_hazard_line');
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');

    const decorDash = primitiveBlock(markup, 'sp_decor_dash');
    expect(decorDash).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorDash).toContain('stroke-dasharray="19.2 19.2"');

    const decorLine = primitiveBlock(markup, 'sp_decor_line');
    expect(decorLine).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decorLine).toContain('stroke-width="16"');
    expect(decorLine).not.toContain('stroke-dasharray');

    const decorPlain = primitiveBlock(markup, 'sp_decor_plain');
    expect(decorPlain).toContain(`fill="${SCENE_PALETTE.decor}"`);
    expect(decorPlain).not.toContain('stroke="');

    // Wall-формы не попадают в плоский слой: их рисуют объёмные объекты.
    for (const id of ['sp_wall_line', 'sp_wall_rect', 'sp_wall_plain']) {
      expect(markup).not.toContain(`data-primitive-id="${id}"`);
    }
  });

  it('wall-формы экструдированы; dash стены — пунктир кромок с шагом flat', () => {
    const markup = dioramaMarkup(scenePrimitives);
    // flat: 20 × 3 и 9.6 × 3; диорама считает шаг по той же формуле.
    const expected: Record<string, string> = {
      sp_wall_line: '60 60',
      sp_wall_rect: '28.8 28.8',
    };
    for (const [id, dashArray] of Object.entries(expected)) {
      const wall = groupBlock(markup, `data-wall-id="${id}:s0"`);
      expect(wall).toContain('data-wall-face="top"');
      expect(wall).toContain('data-wall-dash="true"');
      expect(wall).toContain(`stroke-dasharray="${dashArray}"`);
    }
    // Стена без dash остаётся сплошной: ни пунктира, ни лишних узлов.
    const plain = groupBlock(markup, 'data-wall-id="sp_wall_plain:s0"');
    expect(plain).toContain('data-wall-face="top"');
    expect(plain).not.toContain('data-wall-dash');
    expect(plain).not.toContain('stroke-dasharray');
  });
});
