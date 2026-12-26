import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import { SCENE_PALETTE, toRenderModelFromRecord } from '@/lib/scene';

import {
  ARC_CLOSED_FLOOR,
  ARC_OPEN_WALL,
  ARC_OPEN_WATER,
  DONUT_PATH,
  markupFrom,
  MIXED_PATH,
  primitiveBlock,
  svgPathD,
  svgPathTags,
  svgPatternIds,
  svgUrlRefs,
  TEX_DOOR_LINE,
  TEX_FLOOR_RECT,
  TEX_LABEL,
  TEX_MATRIX_MIXED_WALL,
  TEX_MATRIX_PRIMITIVES,
  TEX_OVERLAY,
  TEX_SHAPES,
  TEX_TOKENS,
  TEX_WALL_ARC,
  TEX_WALL_ELLIPSE,
  TEX_WALL_MIXED,
  TEX_WALL_OPEN_PATH,
  TEX_WALL_PATH,
  TEX_WALL_POLYGON,
  TEX_WALL_RECT,
  TEX_ZONE_LABELED,
  texturedFlatMarkup,
  texturedSurfaces,
} from '@tests/support/curve-render-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE SVG TEXTURE RENDERING ────────────────────────────────
 * Контракт фактур в разметке flat/skew: `off` совпадает с v8 (только
 * `data-texture="off"`), а soft/strong подменяют `fill` замкнутых фигур на
 * `url(#…-tex-…)` и добавляют `<pattern>` в `<defs>`. Открытые стены, двери,
 * подписи, токены, HP, selection и transform-overlay не текстурируются;
 * matrix-фигуры получают паттерн в мировых координатах (не вращается с
 * фигурой), skew — внутри `<g transform>`, а два экземпляра сцены не делят id.
 */

const MATRIX_SURFACES: Record<string, string> = {
  sp_m_floor: 'floor',
  sp_m_wall: 'wall',
  sp_m_water: 'water',
  sp_m_wall_arc: 'wall',
  sp_m_hazard: 'hazard',
};

describe('SceneSvg: texture off', () => {
  it('data-texture="off" и ни одного паттерна/ссылки сверх сетки', () => {
    const markup = texturedFlatMarkup(TEX_SHAPES, 'off');
    expect(markup).toContain('data-texture="off"');
    expect(markup).not.toContain('-tex-');
    expect(texturedSurfaces(markup)).toEqual([]);
    expect(svgPatternIds(markup)).toHaveLength(1);
    expect(svgPatternIds(markup)[0]).toContain('scene-grid-');
    expect(svgUrlRefs(markup)).toEqual(svgPatternIds(markup));
  });

  it('fill/stroke как v8: роли, стена, дверь, пунктир, paper/none', () => {
    const markup = texturedFlatMarkup(TEX_SHAPES, 'off');
    expect(primitiveBlock(markup, 'sp_floor')).toContain(
      `fill="${SCENE_PALETTE.floor}"`,
    );
    expect(primitiveBlock(markup, 'sp_water')).toContain(
      `fill="${SCENE_PALETTE.water}"`,
    );
    expect(primitiveBlock(markup, 'sp_water')).toContain('opacity="0.8"');
    const wall = primitiveBlock(markup, 'sp_wall_closed');
    expect(wall).toContain(`fill="${SCENE_PALETTE.wall}"`);
    expect(wall).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(primitiveBlock(markup, 'sp_door')).toContain(
      `stroke="${SCENE_PALETTE.doorEdge}"`,
    );
    expect(primitiveBlock(markup, 'sp_door')).toContain(
      'stroke-dasharray="7.2 5.6"',
    );
    const hazard = primitiveBlock(markup, 'sp_hazard');
    expect(hazard).toContain(`fill="${SCENE_PALETTE.hazard}"`);
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');
  });
});

describe('SceneSvg: soft/strong паттерны', () => {
  it('добавляет <pattern> базы и ролей и ссылки на них', () => {
    for (const texture of ['soft', 'strong'] as const) {
      const markup = texturedFlatMarkup(
        [TEX_FLOOR_RECT, TEX_WALL_RECT],
        texture,
      );
      expect(markup).toContain(`data-texture="${texture}"`);
      const ids = svgPatternIds(markup);
      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
      for (const surface of [
        'base',
        'floor',
        'water',
        'hazard',
        'decor',
        'wall',
      ]) {
        expect(markup, surface).toMatch(
          new RegExp(`<pattern id="scene-tex-[^"]+-tex-${surface}"`, 'u'),
        );
      }
      for (const ref of svgUrlRefs(markup)) expect(ids).toContain(ref);
    }
    expect(texturedFlatMarkup([TEX_FLOOR_RECT], 'soft')).not.toBe(
      texturedFlatMarkup([TEX_FLOOR_RECT], 'strong'),
    );
  });

  it('base: stone-dark/paper — плитка, none — прозрачный фон', () => {
    const baseFill = (markup: string) =>
      /<rect width="960" height="640" fill="([^"]+)"/u.exec(markup)?.[1];
    const stone = texturedFlatMarkup([], 'soft');
    expect(baseFill(stone)).toMatch(/^url\(#scene-tex-[^"]+-tex-base\)$/u);
    expect(stone).toContain(`fill="${SCENE_PALETTE.mapBase}"`);
    const paper = texturedFlatMarkup([], 'strong', { background: 'paper' });
    expect(baseFill(paper)).toMatch(/-tex-base\)$/u);
    expect(paper).toContain(`fill="${SCENE_PALETTE.paperBase}"`);
    const none = texturedFlatMarkup([], 'soft', { background: 'none' });
    expect(none).toContain(
      '<rect width="960" height="640" fill="transparent">',
    );
    expect(none).not.toContain('-tex-base');
    expect(none).toContain('-tex-floor');
  });

  it('заливка ролей — паттерн, stroke/dash/opacity из surfaceStyle', () => {
    const markup = texturedFlatMarkup(TEX_SHAPES, 'soft');
    const floor = primitiveBlock(markup, 'sp_floor');
    expect(texturedSurfaces(floor)).toEqual(['floor']);
    expect(floor).not.toMatch(/ stroke="/u);
    expect(primitiveBlock(markup, 'sp_water')).toContain('opacity="0.8"');
    expect(texturedSurfaces(primitiveBlock(markup, 'sp_water'))).toEqual([
      'water',
    ]);
    const hazard = primitiveBlock(markup, 'sp_hazard');
    expect(texturedSurfaces(hazard)).toEqual(['hazard']);
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-width="9.6"');
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');
    expect(hazard).toContain('fill-rule="evenodd"');
    expect((hazard.match(/M /gu) ?? []).length).toBeGreaterThanOrEqual(2);
    const decor = primitiveBlock(markup, 'sp_decor_dash');
    expect(texturedSurfaces(decor)).toEqual(['decor']);
    expect(decor).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decor).toContain('stroke-dasharray="19.2 19.2"');
    expect(decor).toContain('opacity="0.9"');
    for (const id of [
      'sp_wall_open',
      'sp_door',
      'sp_hazard_line',
      'sp_floor_line',
    ]) {
      const block = primitiveBlock(markup, id);
      expect(block, id).toContain('fill="none"');
      expect(texturedSurfaces(block), id).toEqual([]);
    }
  });
});

describe('SceneSvg: замкнутые стены и кривые', () => {
  it('закрытые стены — штрих, открытые и дверь — прежний контур', () => {
    const markup = texturedFlatMarkup(
      [
        TEX_WALL_RECT,
        TEX_WALL_ARC,
        TEX_WALL_ELLIPSE,
        TEX_WALL_POLYGON,
        TEX_WALL_ARC,
        ARC_OPEN_WALL,
        TEX_WALL_PATH,
        TEX_WALL_OPEN_PATH,
        TEX_DOOR_LINE,
      ],
      'soft',
    );
    for (const id of [
      'sp_wall_closed',
      'sp_wall_ellipse',
      'sp_wall_polygon',
      'sp_wall_arc',
      'sp_wall_path',
    ]) {
      const block = primitiveBlock(markup, id);
      expect(texturedSurfaces(block), id).toEqual(['wall']);
      expect(block, id).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
      expect(block, id).toContain('stroke-width="9.6"');
    }
    for (const id of ['sp_wall_polygon', 'sp_wall_arc']) {
      expect(primitiveBlock(markup, id)).toContain('fill-rule="evenodd"');
    }
    for (const id of ['sp_0000000007', 'sp_wall_open_path', 'sp_door']) {
      const block = primitiveBlock(markup, id);
      expect(block, id).toContain('fill="none"');
      expect(texturedSurfaces(block), id).toEqual([]);
    }
  });

  it('arc/path: closed — паттерн, open — обводка; evenodd и смешанные слои', () => {
    const markup = texturedFlatMarkup(
      [
        ARC_CLOSED_FLOOR,
        ARC_OPEN_WATER,
        DONUT_PATH,
        MIXED_PATH,
        TEX_WALL_MIXED,
      ],
      'soft',
    );
    const closedArc = primitiveBlock(markup, ARC_CLOSED_FLOOR.id);
    expect(texturedSurfaces(closedArc)).toEqual(['floor']);
    expect(closedArc).not.toMatch(/ stroke="/u);
    const openArc = primitiveBlock(markup, ARC_OPEN_WATER.id);
    expect(openArc).toContain('fill="none"');
    expect(openArc).toContain(`stroke="${SCENE_PALETTE.water}"`);
    expect(texturedSurfaces(openArc)).toEqual([]);
    const donut = primitiveBlock(markup, DONUT_PATH.id);
    expect(donut).toContain('fill-rule="evenodd"');
    expect(texturedSurfaces(donut)).toEqual(['water']);
    const mixed = svgPathTags(primitiveBlock(markup, MIXED_PATH.id));
    expect(mixed).toHaveLength(2);
    expect(texturedSurfaces(mixed[0])).toEqual(['floor']);
    expect(mixed[1]).toContain('fill="none"');
    expect(texturedSurfaces(mixed[1])).toEqual([]);
    expect(mixed[1]).toContain(`stroke="${SCENE_PALETTE.floor}"`);
    const wall = svgPathTags(primitiveBlock(markup, 'sp_wall_mixed'));
    expect(wall).toHaveLength(2);
    expect(texturedSurfaces(wall[0])).toEqual(['wall']);
    expect(wall[0]).toContain('fill-rule="evenodd"');
    expect(wall[0]).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wall[0]).toContain('stroke-dasharray="19.2 19.2"');
    expect(wall[1]).toContain('fill="none"');
    expect(texturedSurfaces(wall[1])).toEqual([]);
    expect(wall[1]).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    const offWall = primitiveBlock(
      texturedFlatMarkup([TEX_WALL_MIXED], 'off'),
      'sp_wall_mixed',
    );
    const offPaths = svgPathTags(offWall);
    expect(offPaths).toHaveLength(2);
    expect(offPaths[0]).toContain(`fill="${SCENE_PALETTE.wall}"`);
    expect(texturedSurfaces(offWall)).toEqual([]);
  });
});

describe('SceneSvg: matrix и skew', () => {
  it('matrix-фигуры: паттерн в мире, d не меняется, transform не ставится', () => {
    const off = texturedFlatMarkup(TEX_MATRIX_PRIMITIVES, 'off');
    const soft = texturedFlatMarkup(TEX_MATRIX_PRIMITIVES, 'soft');
    for (const [id, surface] of Object.entries(MATRIX_SURFACES)) {
      const block = primitiveBlock(soft, id);
      expect(block, id).not.toMatch(/<(?:rect|ellipse|polygon|polyline)\b/u);
      expect(texturedSurfaces(block), id).toEqual([surface]);
      expect(block, id).not.toContain('transform=');
      expect(svgPathD(block), id).toBe(svgPathD(primitiveBlock(off, id)));
    }
    expect(primitiveBlock(soft, 'sp_m_wall')).toContain(
      `stroke="${SCENE_PALETTE.wallEdge}"`,
    );
    expect(primitiveBlock(soft, 'sp_m_hazard')).toContain(
      `stroke="${SCENE_PALETTE.hazardEdge}"`,
    );
    for (const id of ['sp_m_wall_line', 'sp_m_arc_open']) {
      const block = primitiveBlock(soft, id);
      expect(block, id).toContain('fill="none"');
      expect(texturedSurfaces(block), id).toEqual([]);
    }
  });

  it('matrix path со смешанными контурами: closed — паттерн, open — stroke', () => {
    const off = primitiveBlock(
      texturedFlatMarkup([TEX_MATRIX_MIXED_WALL], 'off'),
      'sp_m_mixed_wall',
    );
    const soft = primitiveBlock(
      texturedFlatMarkup([TEX_MATRIX_MIXED_WALL], 'soft'),
      'sp_m_mixed_wall',
    );
    expect(svgPathTags(off)).toHaveLength(2);
    const paths = svgPathTags(soft);
    expect(paths).toHaveLength(2);
    expect(texturedSurfaces(paths[0])).toEqual(['wall']);
    expect(paths[0]).toContain('stroke-width="9.6"');
    expect(paths[1]).toContain('fill="none"');
    expect(texturedSurfaces(paths[1])).toEqual([]);
    expect(`${svgPathD(paths[0])} ${svgPathD(paths[1])}`).toBe(
      `${svgPathD(svgPathTags(off)[0])} ${svgPathD(svgPathTags(off)[1])}`,
    );
  });

  it('skew: паттерны в <defs>, заливка в <g transform>, matrix-путь не вращается', () => {
    const primitives = [
      TEX_FLOOR_RECT,
      TEX_WALL_RECT,
      TEX_MATRIX_PRIMITIVES[0],
    ];
    const flat = texturedFlatMarkup(primitives, 'soft');
    const skew = texturedFlatMarkup(primitives, 'soft', { view: 'skew' });
    expect(skew).toContain('<g transform="matrix(0.866 0.5 -0.866 0.5 0 0)">');
    expect(skew.indexOf('</defs>')).toBeLessThan(
      skew.indexOf('<g transform="matrix(0.866 0.5'),
    );
    const skewBase = /<rect width="960" height="640" fill="([^"]+)"/u.exec(
      skew,
    )?.[1];
    expect(skewBase).toMatch(/-tex-base\)$/u);
    expect(texturedSurfaces(primitiveBlock(skew, 'sp_floor'))).toEqual([
      'floor',
    ]);
    expect(texturedSurfaces(primitiveBlock(skew, 'sp_wall_closed'))).toEqual([
      'wall',
    ]);
    const skewMatrix = primitiveBlock(skew, 'sp_m_floor');
    expect(texturedSurfaces(skewMatrix)).toEqual(['floor']);
    expect(skewMatrix).not.toContain('transform=');
    expect(svgPathD(skewMatrix)).toBe(
      svgPathD(primitiveBlock(flat, 'sp_m_floor')),
    );
  });
});

describe('SceneSvg: нетекстурируемые слои и уникальность', () => {
  it('подписи, токены/HP, selection и transform-overlay без паттерна', () => {
    const markup = texturedFlatMarkup([TEX_ZONE_LABELED, TEX_LABEL], 'strong', {
      tokens: TEX_TOKENS,
      selectedPrimitiveIds: ['sp_zone', 'sp_label'],
      transformOverlay: TEX_OVERLAY,
      hp: true,
    });
    expect(markup).toContain('data-testid="token-base"');
    expect(markup).toContain('data-testid="token-hp-ring"');
    for (const layer of ['tokens', 'ghosts', 'focused', 'labels']) {
      const block = markupFrom(markup, `data-layer="${layer}"`, 'data-layer="');
      expect(block, layer).not.toContain('-tex-');
      expect(block, layer).not.toContain('url(');
    }
    const label = primitiveBlock(markup, 'sp_label');
    expect(label).toContain('data-primitive-kind="label"');
    expect(label).not.toContain('-tex-');
    expect(label).not.toContain('url(');
    const selection = /<rect data-testid="primitive-selection"[^>]*>/u.exec(
      markup,
    )?.[0];
    expect(selection).toContain('fill="none"');
    expect(selection).not.toContain('url(');
    const overlay = markupFrom(
      markup,
      'data-testid="scene-transform-overlay"',
      '<g data-layer="tokens"',
    );
    expect(overlay).not.toContain('-tex-');
    expect(overlay).not.toContain('url(');
  });

  it('два экземпляра одной сцены получают разные id паттернов', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        primitives: [TEX_FLOOR_RECT, TEX_WALL_RECT],
        texture: 'soft',
      }),
    );
    const markup = renderToStaticMarkup(
      createElement(
        'div',
        null,
        ...[0, 1].map((key) => createElement(SceneSvg, { key, scene: model })),
      ),
    );
    const ids = svgPatternIds(markup);
    expect(ids).toHaveLength(14);
    expect(new Set(ids).size).toBe(14);
    const floors = ids.filter((id) => id.endsWith('-tex-floor'));
    expect(floors).toHaveLength(2);
    for (const id of floors) expect(svgUrlRefs(markup)).toContain(id);
  });

  it('детерминирован: повторный рендер совпадает байт-в-байт', () => {
    for (const view of ['flat', 'skew'] as const) {
      expect(texturedFlatMarkup(TEX_SHAPES, 'strong', { view })).toBe(
        texturedFlatMarkup(TEX_SHAPES, 'strong', { view }),
      );
    }
  });
});
