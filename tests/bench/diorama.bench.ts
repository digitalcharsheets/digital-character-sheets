import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { test } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  dioramaObjects,
  dioramaViewBox,
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Плотная сцена у лимитов (300 примитивов, 64 токена, ~600 точек) — замер
 * проекции и сборки SVG. Браузерный замер на целевом ТВ-стике делает владелец;
 * здесь фиксируем стоимость чистой части и размер разметки, чтобы регрессия
 * была видна до выезда.
 */
function denseScene() {
  const primitives: ScenePrimitive[] = [];
  for (let index = 0; index < 80; index += 1) {
    const role = (['floor', 'water', 'hazard', 'decor'] as const)[index % 4];
    primitives.push({
      id: `sp_rect_${index}`,
      kind: 'rect',
      role,
      opacity: 0.8,
      x: (index % 20) + 0.2,
      y: (Math.floor(index / 20) % 12) + 0.2,
      w: 0.8,
      h: 0.8,
    });
  }
  for (let index = 0; index < 100; index += 1) {
    const x = (index % 20) + 0.2;
    const y = (Math.floor(index / 20) % 12) + 0.2;
    primitives.push({
      id: `sp_poly_${index}`,
      kind: 'polygon',
      role: index % 5 === 0 ? 'hazard' : 'floor',
      opacity: 0.7,
      points: [
        { x, y },
        { x: x + 0.6, y },
        { x: x + 0.6, y: y + 0.5 },
        { x, y: y + 0.5 },
      ],
    });
  }
  for (let index = 0; index < 40; index += 1) {
    const x = (index % 8) * 2 + 1;
    const y = (Math.floor(index / 8) % 8) * 1.5 + 1;
    primitives.push({
      id: `sp_wall_${index}`,
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      width: 0.3,
      points: [
        { x, y },
        { x: x + 1, y },
        { x: x + 1, y: y + 0.5 },
        { x: x + 1.5, y: y + 0.5 },
        { x: x + 1.5, y: y + 1 },
      ],
    });
  }
  for (let index = 0; index < 40; index += 1) {
    primitives.push({
      id: `sp_ellipse_${index}`,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.7,
      cx: (index % 10) * 2 + 1,
      cy: (Math.floor(index / 10) % 8) * 1.5 + 1,
      rx: 0.7,
      ry: 0.5,
    });
  }
  for (let index = 0; index < 40; index += 1) {
    primitives.push({
      id: `sp_label_${index}`,
      kind: 'label',
      x: (index % 10) * 2 + 1,
      y: (Math.floor(index / 10) % 8) * 1.5 + 1,
      text: `Zone ${index}`,
      opacity: 1,
    });
  }
  const tokens: SceneToken[] = [];
  for (let index = 0; index < 64; index += 1) {
    tokens.push({
      id: `tk_${index}`,
      kind: index % 3 === 0 ? 'pc' : index % 3 === 1 ? 'enemy' : 'npc',
      label: `Token ${index}`,
      x: (index % 16) * 1.25 + 0.2,
      y: Math.floor(index / 16) * 2 + 0.2,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: index % 10, max: 10 },
    });
  }
  return makeTestScene({ primitives, tokens });
}

const scene = denseScene();
const model = toRenderModelFromRecord(scene);
const markup = renderToStaticMarkup(
  createElement(DioramaSvg, { scene: model, turnTokenId: 'tk_0' }),
);
const markupBytes = Buffer.byteLength(markup, 'utf8');
const polygons = (markup.match(/<polygon/g) ?? []).length;
const nodes = (markup.match(/<[a-z]/g) ?? []).length;

test('диорама: плотная сцена', async ({ bench }) => {
  await (
    await bench(
      `проекция + viewBox (${polygons} полигонов, ${nodes} узлов, ${(markupBytes / 1024).toFixed(0)} КиБ)`,
      () => {
        dioramaObjects(model);
        dioramaViewBox(model);
      },
    )
  ).run();
  await (
    await bench('сборка SVG плотной сцены', () => {
      renderToStaticMarkup(
        createElement(DioramaSvg, { scene: model, turnTokenId: 'tk_0' }),
      );
    })
  ).run();
});
