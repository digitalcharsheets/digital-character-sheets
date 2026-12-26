import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { toRenderModelFromRecord, type SceneRenderModel } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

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
        width: 0.4,
        opacity: 1,
        points: [
          { x: 12, y: 8 },
          { x: 20, y: 8 },
          { x: 20, y: 10 },
        ],
      },
      {
        id: 'sp_door',
        kind: 'polyline',
        role: 'door',
        opacity: 1,
        points: [
          { x: 20, y: 10 },
          { x: 22, y: 12 },
        ],
      },
      {
        id: 'sp_wall_rect',
        kind: 'rect',
        role: 'wall',
        opacity: 0.9,
        x: 2,
        y: 3,
        w: 3,
        h: 2,
        label: 'Vault',
        dash: true,

        wallMode: 'line',
      },
      {
        id: 'sp_wall_polygon',
        kind: 'polygon',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 13, y: 12 },
          { x: 17, y: 12 },
          { x: 15, y: 15 },
        ],

        wallMode: 'line',
      },
      {
        id: 'sp_wall_ellipse',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 20,
        cy: 14,
        rx: 2,
        ry: 1,

        wallMode: 'line',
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

function richModel(): SceneRenderModel {
  const model = toRenderModelFromRecord(richScene());
  return {
    ...model,
    tokens: model.tokens.map((token) =>
      token.id === 'tk_visible'
        ? {
            ...token,
            presentation: {
              ...token.presentation,
              hp: { ratio: 0.5, tone: 'mid' as const },
            },
          }
        : token,
    ),
  };
}

function render(
  model: SceneRenderModel = richModel(),
  turnTokenId?: string | null,
): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: model, turnTokenId }),
  );
}

describe('DioramaSvg — этап 2: стены, стендики, кольца и глубина', () => {
  it('рисует пол, плоские двери, экструдированные стены и стендики', () => {
    const markup = render(richModel(), 'tk_visible');
    expect(markup).toContain('data-testid="diorama-svg"');
    expect(markup).toContain('data-view="diorama"');
    expect(markup).toContain('aria-label="Затопленный зал"');
    expect(markup).toContain('data-layer="base"');
    expect(markup).toContain('data-layer="floor"');
    expect(markup).toContain('data-layer="objects"');
    expect(markup).toContain('data-layer="labels"');

    // Пол/вода/опасность/декор/полигон с дыркой и плоская дверь.
    for (const id of [
      'sp_floor',
      'sp_water',
      'sp_hazard',
      'sp_decor',
      'sp_hole',
      'sp_door',
    ]) {
      expect(markup).toContain(`data-primitive-id="${id}"`);
    }
    expect(markup).toContain('fill-rule="evenodd"');
    expect(markup).toContain('stroke-dasharray="7.2 5.6"');

    // Все wall-формы не остаются плоскими: они в objects, с верхом и боками.
    for (const id of [
      'sp_wall',
      'sp_wall_rect',
      'sp_wall_polygon',
      'sp_wall_ellipse',
    ]) {
      expect(markup).not.toContain(`data-primitive-id="${id}"`);
      expect(markup).toContain(`data-wall-id="${id}:s0"`);
    }
    expect(markup).toContain('data-testid="diorama-wall"');
    expect(markup).toContain('data-wall-id="sp_wall:s1"');
    expect(markup).toContain('data-wall-face="top"');
    expect(markup).toContain('data-object-kind="wall"');

    // Видимый стендик: база, HP-кольцо, кольцо хода, карточка и подпись.
    expect(markup).toContain('data-testid="diorama-token"');
    expect(markup).toContain('data-token-id="tk_visible"');
    expect(markup).toContain('data-token-kind="pc"');
    expect(markup).toContain('data-token-active="true"');
    expect(markup).toContain('data-testid="diorama-token-hp-ring"');
    expect(markup).toContain('data-testid="diorama-token-hp-track"');
    expect(markup).toContain('data-testid="diorama-token-hp-arc"');
    expect(markup).not.toContain('pathLength');
    expect(markup).toContain('data-testid="diorama-token-turn-ring"');
    expect(markup).toContain('data-testid="diorama-token-card"');
    expect(markup).toContain('data-testid="diorama-token-label"');
    expect(markup).toContain('>Mira Voss</text>');
    expect(markup).toContain('>MV</text>');

    // Подписи зон/меток — верхний слой, текст экранирован React.
    expect(markup).toContain('>Hall</text>');
    expect(markup).toContain('>Trap</text>');
    expect(markup).toContain('>Vault</text>');
    expect(markup).toContain('>Drowned hall &amp; &lt;reed&gt;</text>');
    expect(markup.indexOf('data-layer="labels"')).toBeGreaterThan(
      markup.indexOf('data-layer="objects"'),
    );
  });

  it('скрытый токен не попадает в разметку и не меняет кадр', () => {
    const markup = render(richModel(), 'tk_visible');
    expect(markup).not.toContain('tk_hidden');
    expect(markup).not.toContain('Secret cultist');
    expect(markup).not.toContain('data-token-id="tk_hidden"');
    expect(markup).toContain('data-token-id="tk_visible"');

    const withoutHidden = richModel();
    const viewBoxOf = (value: string) =>
      /viewBox="([^"]+)"/.exec(value)?.[1] ?? '';
    const visibleOnly = render(
      {
        ...withoutHidden,
        tokens: withoutHidden.tokens.filter((token) => token.visible),
      },
      null,
    );
    expect(viewBoxOf(markup)).toBe(viewBoxOf(visibleOnly));
  });

  it('полное HP даёт полный цветной круг, а не дугу', () => {
    const model = richModel();
    const full = render(
      {
        ...model,
        tokens: model.tokens.map((token) =>
          token.id === 'tk_visible'
            ? {
                ...token,
                presentation: {
                  ...token.presentation,
                  hp: { ratio: 1, tone: 'high' as const },
                },
              }
            : token,
        ),
      },
      'tk_visible',
    );
    expect(full).toContain('data-testid="diorama-token-hp-arc"');
    expect(full).toContain('stroke="#3f8f5f"');
    expect(full).not.toContain('pathLength');
    expect(full).not.toContain('<path data-testid="diorama-token-hp-arc"');
  });

  it('кольцо хода рисуется только у активного токена; без HP кольца нет', () => {
    const model = richModel();
    const noActive = render(model, null);
    expect(noActive).not.toContain('data-testid="diorama-token-turn-ring"');
    expect(noActive).toContain('data-testid="diorama-token-hp-ring"');
    expect(noActive).toContain('data-token-active="false"');

    const noHp = render(
      {
        ...model,
        tokens: model.tokens.map((token) => ({
          ...token,
          showHp: false,
        })),
      },
      'tk_visible',
    );
    expect(noHp).not.toContain('data-testid="diorama-token-hp-ring"');
    expect(noHp).toContain('data-testid="diorama-token-turn-ring"');
  });

  it('затемнение базы понимает короткий hex и не ломает не-hex цвет', () => {
    const base = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          {
            id: 'tk_color',
            kind: 'pc',
            label: 'Mira Voss',
            x: 6,
            y: 6,
            size: 1,
            visible: true,
            showHp: false,
          },
        ],
      }),
    );
    const withColor = (color: string) => ({
      ...base,
      tokens: base.tokens.map((token) => ({
        ...token,
        presentation: { ...token.presentation, color },
      })),
    });

    const short = render(withColor('#fa0'), null);
    expect(short).not.toContain('NaN');
    // #ffaa00, затемнённый на 0.62 и 0.42 для базы и контура.
    expect(short).toContain('fill="#9e6900"');
    expect(short).toContain('stroke="#6b4700"');

    const css = render(withColor('rgb(1, 2, 3)'), null);
    expect(css).not.toContain('NaN');
    expect(css).toContain('fill="rgb(1, 2, 3)"');
  });

  it('снимок SVG детерминирован для контрольной сцены', () => {
    const markup = render(richModel(), 'tk_visible');
    expect(markup).toMatchSnapshot();
    expect(render(richModel(), 'tk_visible')).toBe(markup);
  });

  it('пустая сцена даёт валидный SVG с сеткой и без NaN', () => {
    const markup = render(
      { ...toRenderModelFromRecord(makeTestScene()), tokens: [] },
      null,
    );
    expect(markup).toContain('data-testid="diorama-svg"');
    expect(markup).toContain('data-testid="diorama-base"');
    expect(markup).not.toContain('NaN');
    expect(markup).not.toContain('data-testid="diorama-token"');
    expect(
      render({ ...toRenderModelFromRecord(makeTestScene()), tokens: [] }),
    ).toBe(markup);
  });
});
