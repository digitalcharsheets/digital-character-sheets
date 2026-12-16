import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { toRenderModelFromRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

function render(scene = makeTestScene()): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: toRenderModelFromRecord(scene) }),
  );
}

function richScene() {
  return makeTestScene({
    name: 'Затопленный зал',
    primitives: [
      {
        id: 'sp_floor',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 10,
        h: 6,
        label: 'Hall',
      },
      {
        id: 'sp_water',
        kind: 'rect',
        role: 'water',
        opacity: 0.8,
        x: 2,
        y: 9,
        w: 8,
        h: 3,
      },
      {
        id: 'sp_hazard',
        kind: 'polygon',
        role: 'hazard',
        opacity: 0.9,
        points: [
          { x: 14, y: 2 },
          { x: 18, y: 2 },
          { x: 16, y: 5 },
        ],
        label: 'Trap',
      },
      {
        id: 'sp_decor',
        kind: 'ellipse',
        role: 'decor',
        opacity: 1,
        cx: 8,
        cy: 4,
        rx: 2,
        ry: 1,
      },
      {
        id: 'sp_hole',
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 3, y: 12 },
          { x: 7, y: 12 },
          { x: 7, y: 14 },
          { x: 3, y: 14 },
        ],
        holes: [
          [
            { x: 4, y: 12.5 },
            { x: 6, y: 12.5 },
            { x: 6, y: 13.5 },
            { x: 4, y: 13.5 },
          ],
        ],
      },
      {
        id: 'sp_label',
        kind: 'label',
        x: 12,
        y: 3,
        text: 'Drowned hall & <reed>',
        opacity: 1,
        size: 1.5,
      },
      {
        id: 'sp_wall',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 12, y: 8 },
          { x: 20, y: 8 },
        ],
      },
      {
        id: 'sp_door',
        kind: 'polyline',
        role: 'door',
        opacity: 1,
        points: [
          { x: 20, y: 8 },
          { x: 22, y: 10 },
        ],
      },
    ],
    tokens: [
      {
        id: 'tk_hidden',
        kind: 'enemy',
        label: 'Secret cultist',
        x: 5,
        y: 5,
        size: 1,
        visible: false,
        showHp: true,
        manualVitals: { current: 3, max: 9 },
      },
      {
        id: 'tk_visible',
        kind: 'pc',
        label: 'Mira Voss',
        x: 6,
        y: 6,
        size: 1,
        visible: true,
        showHp: true,
      },
    ],
  });
}

describe('DioramaSvg — этап 1: пол, сетка, зоны и подписи', () => {
  it('рисует пол, сетку и подписи, не рисуя стены, двери и токены', () => {
    const markup = render(richScene());
    expect(markup).toContain('data-testid="diorama-svg"');
    expect(markup).toContain('data-view="diorama"');
    expect(markup).toContain('aria-label="Затопленный зал"');
    expect(markup).toContain('data-layer="base"');
    expect(markup).toContain('data-layer="floor"');
    expect(markup).toContain('data-layer="labels"');
    expect(markup).toContain('data-testid="diorama-grid"');

    // Пол/вода/опасность/декор/полигон с дыркой — на месте.
    for (const id of [
      'sp_floor',
      'sp_water',
      'sp_hazard',
      'sp_decor',
      'sp_hole',
    ]) {
      expect(markup).toContain(`data-primitive-id="${id}"`);
    }
    expect(markup).toContain('fill-rule="evenodd"');
    expect(markup).toContain('stroke-dasharray="7.2 5.6"');

    // Стены и двери — этап 2; их нет даже в разметке.
    expect(markup).not.toContain('data-primitive-id="sp_wall"');
    expect(markup).not.toContain('data-primitive-id="sp_door"');

    // Подписи — верхний слой, текст экранирован React.
    expect(markup).toContain('>Hall</text>');
    expect(markup).toContain('>Trap</text>');
    expect(markup).toContain('>Drowned hall &amp; &lt;reed&gt;</text>');
  });

  it('не раскрывает скрытые и видимые токены: их данных в диораме нет', () => {
    const markup = render(richScene());
    expect(markup).not.toContain('tk_hidden');
    expect(markup).not.toContain('tk_visible');
    expect(markup).not.toContain('Secret cultist');
    expect(markup).not.toContain('Mira Voss');
    expect(markup).not.toContain('data-token-id');
    expect(markup).not.toContain('data-token-kind');
  });

  it('пустая сцена даёт валидный SVG с сеткой и без NaN', () => {
    const markup = render();
    expect(markup).toContain('data-testid="diorama-svg"');
    expect(markup).toContain('data-testid="diorama-base"');
    expect(markup).not.toContain('NaN');
    expect(markup).toContain('viewBox="');
    expect(render()).toBe(markup);
  });
});
