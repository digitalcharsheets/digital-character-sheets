import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  SCENE_PALETTE,
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: HIDDEN TOKEN MARKER ────────────────────────────────────────
 * Скрытый токен виден только мастеру (редактор, GM-превью, GM-RUN): на ТВ и
 * у игрока его нет в allowlist-виде. В плоском рендере он получает заметный
 * маркер (пунктирное кольцо + слэш), не ломая HP, кольцо хода и выделение.
 */

const BASE_SCENE = makeTestScene({
  tokens: [
    {
      id: 'tk_hidden',
      kind: 'enemy',
      label: 'Shaman',
      x: 20,
      y: 2,
      size: 1,
      visible: false,
      showHp: true,
      manualVitals: { current: 12, max: 30 },
    },
    {
      id: 'tk_visible',
      kind: 'npc',
      label: 'Guide',
      x: 3,
      y: 5,
      size: 1,
      visible: true,
      showHp: false,
    },
  ],
});

function renderFlat(
  model = toRenderModelFromRecord(BASE_SCENE),
  props: { turnTokenId?: string | null; selectedTokenIds?: string[] } = {},
): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, { scene: model, ...props }),
  );
}

describe('маркер скрытого токена в плоском рендере', () => {
  it('рисует маркер только у visible:false и только в flat', () => {
    const markup = renderFlat();
    expect(markup.match(/data-testid="token-hidden-marker"/g)).toHaveLength(1);

    // Маркер принадлежит скрытому токену, а не соседнему видимому.
    const hiddenStart = markup.indexOf('data-token-id="tk_hidden"');
    const visibleStart = markup.indexOf('data-token-id="tk_visible"');
    const markerStart = markup.indexOf('data-testid="token-hidden-marker"');
    expect(hiddenStart).toBeGreaterThanOrEqual(0);
    expect(markerStart).toBeGreaterThan(hiddenStart);
    expect(markerStart).toBeLessThan(visibleStart);

    // Пунктирное кольцо + слэш цветом из палитры (с тёмной подложкой).
    const hiddenBlock = markup.slice(hiddenStart, visibleStart);
    expect(hiddenBlock).toContain(`stroke="${SCENE_PALETTE.hiddenMarker}"`);
    expect(hiddenBlock).toContain('stroke-dasharray="5.2 4"');
    expect(hiddenBlock).toContain('<line');
  });

  it('не ломает HP-кольцо, кольцо хода и рамку выделения скрытого токена', () => {
    const markup = renderFlat(toRenderModelFromRecord(BASE_SCENE), {
      turnTokenId: 'tk_hidden',
      selectedTokenIds: ['tk_hidden'],
    });
    // Выбранный токен — focused: он поднят в верхний слой `focused`, а не
    // остаётся в общем слое токенов, поэтому границу блока берём по слою
    // подписей, который идёт следом, а не по соседнему токену.
    const hiddenStart = markup.indexOf('data-token-id="tk_hidden"');
    const labelsStart = markup.indexOf('data-layer="labels"');
    const visibleStart = markup.indexOf('data-token-id="tk_visible"');
    expect(hiddenStart).toBeGreaterThan(visibleStart);
    expect(labelsStart).toBeGreaterThan(hiddenStart);
    const hiddenBlock = markup.slice(hiddenStart, labelsStart);

    // manualVitals 12/30 + showHp → кольцо HP (тон mid) остаётся на месте.
    expect(hiddenBlock).toContain('data-testid="token-hp-ring"');
    expect(hiddenBlock).toContain(`stroke="${SCENE_PALETTE.hpMid}"`);
    expect(hiddenBlock).toContain('data-testid="token-turn-ring"');
    // Рамка выделения рисуется после токенов и подписей.
    expect(markup.match(/data-testid="token-selection"/g)).toHaveLength(1);
    expect(markup.indexOf('data-testid="token-selection"')).toBeGreaterThan(
      labelsStart,
    );
    expect(
      markup.indexOf('data-focused-token-ids="tk_hidden"'),
    ).toBeGreaterThan(-1);
  });

  it('у видимого токена маркера нет; явный visible:true тоже без маркера', () => {
    const visibleOnly = toRenderModelFromRecord(
      makeTestScene({
        tokens: [BASE_SCENE.tokens[1]],
      }),
    );
    const markup = renderFlat(visibleOnly);
    expect(markup).not.toContain('token-hidden-marker');
    expect(markup).not.toContain(`stroke="${SCENE_PALETTE.hiddenMarker}"`);
  });

  it('allowlist-вид ТВ/игрока без visible не получает маркер и HP', () => {
    // DisplayTokenView не содержит visible: все токены allowlist-вида видимы.
    const tvModel = toRenderModelFromDisplayScene({
      id: 'sc_TV00000001',
      name: 'TV',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
      rev: 1,
      tokens: [
        {
          id: 'tk_tv',
          kind: 'enemy',
          label: 'Shaman',
          x: 20,
          y: 2,
          size: 1,
          showHp: false,
        },
      ],
    });
    expect(tvModel.tokens[0].visible).toBe(true);
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, { scene: tvModel }),
    );
    expect(markup).not.toContain('token-hidden-marker');
    expect(markup).not.toContain('token-hp-ring');
  });

  it('диорама по-прежнему не рисует скрытый токен и его маркер', () => {
    const markup = renderToStaticMarkup(
      createElement(DioramaSvg, {
        scene: toRenderModelFromRecord(BASE_SCENE),
        turnTokenId: 'tk_hidden',
      }),
    );
    expect(markup).not.toContain('tk_hidden');
    expect(markup).not.toContain('Shaman');
    expect(markup).not.toContain('token-hidden-marker');
    expect(markup).toContain('data-token-id="tk_visible"');
  });
});
