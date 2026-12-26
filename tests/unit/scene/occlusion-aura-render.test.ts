import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import {
  DioramaSvg,
  type DioramaSvgProps,
} from '@/components/scene/diorama-svg';
import {
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: DIORAMA AURA RENDER ────────────────────────────────────────
 * Разметка ауры focused-токена: один `<mask>` на сцену, белый фон и
 * радиальные градиенты в центрах карточек, `data-aura`/`mask` только на
 * стенах, `opacity` не 0.12. Focused-токен остаётся один (в слое focused),
 * ghost и подписи маской не затрагиваются. Модель ауры — в
 * `occlusion-aura.test.ts`.
 */

const WALL_RECT: ScenePrimitive = {
  id: 'sp_wall',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  x: 4,
  y: 5,
  w: 4,
  h: 1,

  wallMode: 'line',
};

function token(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: true,
    // Ручные виталии дают HP-кольцо и призраку: без них ghost остаётся без HP.
    manualVitals: { current: 6, max: 10 },
    ...overrides,
  };
}

function model(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [],
): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ tokens, primitives }));
}

function render(
  scene: SceneRenderModel,
  props: Omit<DioramaSvgProps, 'scene'> = {},
): string {
  return renderToStaticMarkup(createElement(DioramaSvg, { scene, ...props }));
}

function count(markup: string, pattern: RegExp): number {
  return (markup.match(pattern) ?? []).length;
}

function layer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  if (start < 0) throw new Error(`нет слоя ${name}`);
  // Слои плоские (лежат прямо в корневом <g>), поэтому граница — следующий
  // data-layer или закрытие корневой группы.
  const next = markup.indexOf('<g data-layer="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
}

describe('DioramaSvg: аура focused — mask, opacity и несколько токенов', () => {
  it('focused без других токенов: стена не срезается (opacity 1), а получает ауру и mask', () => {
    const markup = render(
      model([token({ id: 'tk_a', label: 'A', x: 5, y: 4 })], [WALL_RECT]),
      { focusTokenIds: ['tk_a'], turnTokenId: 'tk_a' },
    );
    expect(markup).toContain('data-focused-token-ids="tk_a"');
    expect(markup).toContain('data-aura-focus-ids="tk_a"');
    // Один focused-токен в слое focused, без дубля в objects и без призрака.
    expect(count(markup, /data-token-id=/g)).toBe(1);
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(1);
    expect(layer(markup, 'focused')).toContain('data-token-id="tk_a"');
    expect(layer(markup, 'objects')).not.toContain('data-token-id="tk_a"');
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(0);
    expect(markup).not.toContain('data-occluded=');

    // Маска одна на сцену, градиент один; id детерминирован по сцене, центр —
    // по карточке токена (34.64; 178), радиус — 2.4 клетки = 96 px.
    expect(count(markup, /data-testid="diorama-aura-mask"/g)).toBe(1);
    expect(markup).toMatch(
      /<mask id="diorama-aura-sc_AAAAAAAAAA" data-testid="diorama-aura-mask" maskUnits="userSpaceOnUse"/,
    );
    expect(count(markup, /<radialGradient /g)).toBe(1);
    expect(count(markup, /data-testid="diorama-aura-gradient"/g)).toBe(1);
    expect(markup).toContain(
      'id="diorama-aura-sc_AAAAAAAAAA-tk_a" data-testid="diorama-aura-gradient" gradientUnits="userSpaceOnUse" cx="34.64" cy="178" r="96"',
    );
    expect(markup).toContain(
      'data-aura-token="tk_a" cx="34.64" cy="178" r="96" fill="url(#diorama-aura-sc_AAAAAAAAAA-tk_a)"',
    );
    // Стопы: до 55% радиуса стена скрыта, к 100% видна целиком.
    expect(markup).toContain('<stop offset="0" stop-color="#000000">');
    expect(markup).toContain('<stop offset="0.55" stop-color="#000000">');
    expect(markup).toContain('<stop offset="0.78" stop-color="#8a8a8a">');
    expect(markup).toContain('<stop offset="1" stop-color="#ffffff">');
    expect(markup).toMatch(
      /<rect x="-568\.26" y="-14" width="1413\.64" height="828" fill="#ffffff">/,
    );

    // Стена-экран перед focused: аура + mask, opacity 1 и никакого cutaway.
    expect(markup).toMatch(
      /data-wall-id="sp_wall:s0" data-aura="true" data-aura-for="tk_a" mask="url\(#diorama-aura-sc_AAAAAAAAAA\)"[^>]*opacity="1"/,
    );
    expect(markup).not.toContain('data-cutaway=');
    expect(markup).not.toContain('data-cutaway-kind=');
    // Стена позади focused (s3) без ауры и mask.
    expect(markup).toMatch(
      /data-wall-id="sp_wall:s3" data-object-kind="wall" opacity="1"/,
    );
    // mask висит только на стенах: токены, призраки и подписи не маскируются.
    expect(count(markup, /mask="url\(#/g)).toBe(
      count(markup, /data-aura="true"/g),
    );
    for (const name of ['ghosts', 'focused', 'labels']) {
      expect(layer(markup, name)).not.toContain('mask="url(');
    }
  });

  it('несколько focused: общий mask и по кругу-градиенту на каждый токен', () => {
    const markup = render(
      model(
        [
          token({ id: 'tk_a', label: 'A', x: 4.5, y: 4 }),
          token({ id: 'tk_b', label: 'B', x: 5, y: 4 }),
        ],
        [WALL_RECT],
      ),
      { focusTokenIds: ['tk_a', 'tk_b'] },
    );
    expect(markup).toContain('data-focused-token-ids="tk_a,tk_b"');
    expect(markup).toContain('data-aura-focus-ids="tk_a,tk_b"');
    expect(count(markup, /data-testid="diorama-aura-mask"/g)).toBe(1);
    expect(count(markup, /<radialGradient /g)).toBe(2);
    expect(count(markup, /data-aura-token=/g)).toBe(2);
    expect(markup).toContain('id="diorama-aura-sc_AAAAAAAAAA-tk_a"');
    expect(markup).toContain('id="diorama-aura-sc_AAAAAAAAAA-tk_b"');
    expect(count(markup, /data-token-id=/g)).toBe(2);
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(0);
    const focused = layer(markup, 'focused');
    expect(focused).toContain('data-token-id="tk_a"');
    expect(focused).toContain('data-token-id="tk_b"');
  });
});
