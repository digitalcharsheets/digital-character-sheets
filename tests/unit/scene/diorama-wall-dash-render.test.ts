import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  DIORAMA_WALL_DASH_STROKE,
  dioramaObjects,
  makePath,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  arcPrimitive,
  dioramaMarkup,
  groupBlock,
  modelFor,
  point,
  wallObjectsOf,
} from '@tests/support/curve-render-shapes';
import { dioramaModel } from '@tests/support/diorama-render-scenes';
import { denseAffineScene } from '@tests/support/scene-affine-render';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  OCCLUSION_PRIMITIVE_IDS,
  OCCLUSION_PRIMITIVES,
  OCCLUSION_TOKEN_IDS,
  OCCLUSION_TOKENS,
} from '@tests/support/scene-occlusion';
import { dashArray, hasEdge, WALL_RECT } from '@tests/support/scene-wall-style';

/**
 * ─── LANDMARK: DIORAMA WALL DASH RENDER ───────────────────────────────────
 * Пунктир стен на всех wall-формах (rect/ellipse/polygon/path/arc/polyline),
 * совместимость с перекрытиями, аурой и фактурами v9, замер плотной сцены.
 * Ключевой инвариант: пунктир добавляет только `<path data-wall-dash>` внутри
 * группы стены — без `dash` разметка не меняется, а маска ауры и opacity
 * группы действуют на кромки вместе с гранями.
 */

describe('пунктир стены в диораме: все формы и совместимость', () => {
  it('все wall-формы: пунктир по рёбрам каждой видимой грани, не только верха', () => {
    const rect: SceneShapePrimitive = {
      id: 'sp_w_rect',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 1,
      y: 1,
      w: 2,
      h: 1,
      dash: true,

      wallMode: 'line',
    };
    const ellipse: SceneShapePrimitive = {
      id: 'sp_w_ellipse',
      kind: 'ellipse',
      role: 'wall',
      opacity: 1,
      cx: 6,
      cy: 3,
      rx: 1.5,
      ry: 1,
      dash: true,

      wallMode: 'line',
    };
    const polygon: SceneShapePrimitive = {
      id: 'sp_w_polygon',
      kind: 'polygon',
      role: 'wall',
      opacity: 1,
      points: [point(9, 1), point(11, 1), point(11, 3), point(9, 3)],
      holes: [
        [point(9.5, 1.5), point(10.5, 1.5), point(10.5, 2.5), point(9.5, 2.5)],
      ],
      dash: true,

      wallMode: 'line',
    };
    const path: SceneShapePrimitive = {
      ...makePath(GRID, [point(13, 1), point(16, 1), point(14.5, 3)], {
        role: 'wall',
        closed: true,
      }),
      id: 'sp_w_path',
      wallMode: 'line',
      width: 0.4,
      dash: true,
    };
    const arc: SceneShapePrimitive = arcPrimitive(
      'sp_w_arc',
      { cx: 20, cy: 3, rx: 2, ry: 1.5, start: 200, end: 340 },
      { closed: false, width: 0.4, dash: true },
    );
    const line: SceneShapePrimitive = {
      id: 'sp_w_line',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      width: 0.5,
      points: [point(1, 8), point(4, 8)],
      dash: true,
      dashSpacing: 2,
    };
    const plain: SceneShapePrimitive = {
      ...WALL_RECT,
      id: 'sp_w_plain',
      x: 8,
      y: 8,
      w: 2,
      h: 1,
    };
    const primitives: ScenePrimitive[] = [
      rect,
      ellipse,
      polygon,
      path,
      arc,
      line,
      plain,
    ];
    const walls = wallObjectsOf(modelFor(primitives));
    const dashed = walls.filter((wall) => wall.dash !== undefined);
    expect(dashed.length).toBeGreaterThan(20);
    // Пунктир есть у всех объектов (призм и кубов) каждой стены с dash.
    for (const id of [
      rect.id,
      ellipse.id,
      polygon.id,
      path.id,
      arc.id,
      line.id,
    ]) {
      const own = walls.filter((wall) => wall.id.startsWith(`${id}:`));
      expect(own.length, `объекты стены ${id}`).toBeGreaterThan(0);
      for (const wall of own) {
        expect(wall.dash, `пунктир ${wall.id}`).toBeDefined();
      }
    }
    for (const wall of dashed) {
      const dash = wall.dash;
      expect(dash, `пунктир у ${wall.id}`).toBeDefined();
      expect(dash!.strokeWidth).toBe(DIORAMA_WALL_DASH_STROKE);
      expect(dash!.edges.length).toBeGreaterThan(0);
      // Каждое ребро каждой видимой грани (top и боковин) — в пунктире.
      expect(wall.faces.some((face) => face.kind === 'top')).toBe(true);
      expect(wall.faces.some((face) => face.kind !== 'top')).toBe(true);
      for (const face of wall.faces) {
        for (let index = 0; index < face.points.length; index += 1) {
          expect(
            hasEdge(
              dash!.edges,
              face.points[index],
              face.points[(index + 1) % face.points.length],
            ),
            `${wall.id}: ребро ${face.kind}[${index}]`,
          ).toBe(true);
        }
      }
    }
    // Шаг: rect — 0.24 × 40 × 2, полилиния — 0.5 × 40 × 2, path/arc — 0.4.
    expect(dashArray(rect)).toBe('19.2 19.2');
    expect(dashArray(line)).toBe('40 40');
    expect(dashArray(path)).toBe('32 32');
    expect(dashArray(arc)).toBe('32 32');
    expect(dashArray(plain)).toBeUndefined();

    // Сплошная стена и её кубы пунктира не получают.
    for (const id of [
      'sp_w_plain:s0',
      'cube:8000:8000',
      'cube:10000:8000',
      'cube:10000:9000',
      'cube:8000:9000',
    ]) {
      const wall = walls.find((object) => object.id === id);
      expect(wall, `объект ${id}`).toBeDefined();
      expect(wall!.dash, `без пунктира ${id}`).toBeUndefined();
    }

    // В разметке пунктир есть у каждой группы стен с dash (включая кубы),
    // а у сплошной стены его нет.
    const markup = dioramaMarkup(primitives);
    const groups = [
      ...markup.matchAll(
        /<g data-testid="diorama-wall" data-wall-id="([^"]+)"[^>]*>([\s\S]*?)<\/g>/gu,
      ),
    ].map((match) => ({ id: match[1], body: match[2] }));
    expect(groups.length).toBe(walls.length);
    // Кубы не несут id примитива, поэтому сверяем по объектам: каждая
    // группа с dash в модели обязана иметь путь пунктира, остальные — нет.
    const dashedWallIds = new Set(dashed.map((wall) => wall.id));
    for (const group of groups) {
      const dashedGroup = dashedWallIds.has(group.id);
      expect(group.body.includes('data-wall-dash="true"'), group.id).toBe(
        dashedGroup,
      );
      expect(group.body.includes('stroke-dasharray='), group.id).toBe(
        dashedGroup,
      );
    }
  });

  it('D68/D69 и фактуры: пунктир внутри группы стены, остальное байт-в-байт', () => {
    const withDash = OCCLUSION_PRIMITIVES.map((primitive) =>
      primitive.id === OCCLUSION_PRIMITIVE_IDS.wallScreen
        ? { ...primitive, dash: true, dashSpacing: 2 }
        : primitive,
    );
    const render = (scene: SceneRenderModel, props = {}) =>
      renderToStaticMarkup(createElement(DioramaSvg, { scene, ...props }));
    // Пунктир — единственное отличие: без его путей разметка совпадает с
    // обычной (те же группы, порядок, ghost, аура, маска, паттерны граней).
    const stripDash = (markup: string) =>
      markup.replace(
        /<path data-wall-dash="true" d="[^"]*"[^>]*><\/path>/gu,
        '',
      );
    for (const texture of ['off', 'strong'] as const) {
      const plain = dioramaModel(OCCLUSION_TOKENS, OCCLUSION_PRIMITIVES, {
        texture,
      });
      const dashed = dioramaModel(OCCLUSION_TOKENS, withDash, { texture });
      const plainMarkup = render(plain);
      const dashedMarkup = render(dashed);
      expect(stripDash(dashedMarkup)).toBe(plainMarkup);
      expect(dashedMarkup).not.toContain('NaN');
      // Авто-cutaway остаётся: стена режет карточку и получает 0.3.
      const cut = groupBlock(
        dashedMarkup,
        `data-wall-id="${OCCLUSION_PRIMITIVE_IDS.wallScreen}:s0"`,
      );
      expect(cut).toContain('data-cutaway="true"');
      expect(cut).toContain('data-wall-dash="true"');
      expect(cut).toContain('stroke-dasharray="19.2 19.2"');
      expect(dashedMarkup).toContain('data-testid="diorama-token-ghost"');
      if (texture === 'strong') {
        expect(cut).toContain('-tex-wall-top');
      }
    }
    // Focused-токен за стеной: аура-маска висит на группе, а пунктир — внутри
    // неё, поэтому кромки гаснут вокруг карточки вместе с гранями.
    const aura = render(
      dioramaModel(OCCLUSION_TOKENS, withDash, { texture: 'strong' }),
      { focusTokenIds: [OCCLUSION_TOKEN_IDS.behindWall] },
    );
    const masked = groupBlock(
      aura,
      `data-wall-id="${OCCLUSION_PRIMITIVE_IDS.wallScreen}:s0"`,
    );
    expect(masked).toContain('data-aura="true"');
    expect(masked).toContain('mask="url(#diorama-aura-');
    expect(masked).toContain('data-wall-dash="true"');
    expect(aura).toContain('data-testid="diorama-aura-mask"');
  });

  it('замер: плотная сцена, все стены пунктирные — без NaN и в мягком бюджете', () => {
    const dense = denseAffineScene(240);
    const walls = dense.model.primitives.filter(
      (primitive) => primitive.kind !== 'label' && primitive.role === 'wall',
    );
    const dashed: SceneRenderModel = {
      ...dense.model,
      primitives: dense.model.primitives.map((primitive) =>
        primitive.kind !== 'label' && primitive.role === 'wall'
          ? { ...primitive, dash: true, dashSpacing: 2 }
          : primitive,
      ),
    };
    const render = (scene: SceneRenderModel) => {
      const started = performance.now();
      const markup = renderToStaticMarkup(createElement(DioramaSvg, { scene }));
      return { markup, ms: performance.now() - started };
    };
    render(dense.model);
    const plain = render(dense.model);
    const withDash = render(dashed);
    const plainWalls = dioramaObjects(dense.model).length;
    const dashedWalls = dioramaObjects(dashed).length;
    console.log(
      `[r11-dash] walls=${walls.length} objects=${dashedWalls}/${plainWalls} ` +
        `plain=${plain.ms.toFixed(1)}ms dashed=${withDash.ms.toFixed(1)}ms ` +
        `sizes=${plain.markup.length}/${withDash.markup.length}`,
    );
    expect(withDash.markup).not.toContain('NaN');
    expect(withDash.markup).toContain('data-wall-dash="true"');
    // Пунктир не меняет ни порядок объектов, ни остальную разметку.
    expect(plainWalls).toBe(dashedWalls);
    expect(
      withDash.markup.replace(
        /<path data-wall-dash="true" d="[^"]*"[^>]*><\/path>/gu,
        '',
      ),
    ).toBe(plain.markup);
    // Щедрый потолок: замер в отчёт, запас на медленный CI.
    expect(withDash.ms).toBeLessThan(8000);
  });
});
