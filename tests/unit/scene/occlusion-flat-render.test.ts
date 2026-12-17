import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg, type SceneSvgProps } from '@/components/scene/scene-svg';
import {
  SKEW_MATRIX,
  toRenderModelFromRecord,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: FLAT OCCLUSION RENDER ──────────────────────────────────────
 * Плоская карта (и скос): порядок токенов по базе, focused наверх, призрак
 * перекрытого в tactical, притухание передних, подписи в верхнем слое с
 * выносками и `token-selection` после них. Ghost не несёт `data-token-id` и
 * не ломает счётчики HP/ход/подписей.
 */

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

const PAIR: SceneToken[] = [
  token({ id: 'tk_a', label: 'Drowned guard', x: 9, y: 8 }),
  token({ id: 'tk_b', label: 'Drowned sentinel', x: 9.5, y: 8 }),
];

function model(tokens: SceneToken[] = PAIR): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ tokens }));
}

function render(
  scene: SceneRenderModel,
  props: Omit<SceneSvgProps, 'scene'> = {},
): string {
  return renderToStaticMarkup(createElement(SceneSvg, { scene, ...props }));
}

function count(markup: string, pattern: RegExp): number {
  return (markup.match(pattern) ?? []).length;
}

function layer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  if (start < 0) throw new Error(`нет слоя ${name}`);
  const next = markup.indexOf('<g data-layer="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
}

describe('SceneSvg: режим и фокус на корне', () => {
  it('data-occlusion-mode всегда на svg; tactical по умолчанию, cinematic по пропсу', () => {
    const tactical = render(model());
    expect(tactical).toContain('data-occlusion-mode="tactical"');
    expect(tactical).not.toContain('data-focused-token-ids');
    const cinematic = render(model(), { occlusionMode: 'cinematic' });
    expect(cinematic).toContain('data-occlusion-mode="cinematic"');
    expect(cinematic).not.toContain('data-focused-token-ids');
  });

  it('data-focused-token-ids: selectedTokenIds, затем hovered, без дублей', () => {
    const focused = render(model(), {
      selectedTokenIds: ['tk_b'],
      hoveredTokenId: 'tk_a',
    });
    expect(focused).toContain('data-focused-token-ids="tk_b,tk_a"');
    const hoveredOnly = render(model(), { hoveredTokenId: 'tk_b' });
    expect(hoveredOnly).toContain('data-focused-token-ids="tk_b"');
  });
});

describe('SceneSvg: tactical — порядок, призрак и подписи с выносками', () => {
  it('порядок по базе, ghost у заднего, подписи в верхнем слое после ghost', () => {
    const markup = render(model(), { turnTokenId: 'tk_a' });
    const tokens = layer(markup, 'tokens');
    expect(tokens.indexOf('data-token-id="tk_a"')).toBeLessThan(
      tokens.indexOf('data-token-id="tk_b"'),
    );
    expect(tokens).toMatch(/data-token-id="tk_a"[^>]*data-overlap="token"/);
    expect(tokens).not.toMatch(/data-token-id="tk_b"[^>]*data-overlap=/);
    expect(count(markup, /data-token-id=/g)).toBe(2);
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(1);

    const ghosts = layer(markup, 'ghosts');
    expect(ghosts).toMatch(
      /data-testid="token-ghost" data-ghost-token-id="tk_a" data-ghost-reason="token"[^>]*opacity="0\.38"/,
    );
    expect(ghosts).not.toContain('data-token-id');
    expect(ghosts).not.toContain('token-hidden-marker');
    for (const testId of [
      'token-ghost-base',
      'token-ghost-hp-ring',
      'token-ghost-hp-arc',
      'token-ghost-turn-ring',
    ]) {
      expect(ghosts).toContain(`data-testid="${testId}"`);
    }
    // Ghost не подменяет обычные счётчики HP/ход/подписи.
    expect(count(markup, /data-testid="token-hp-ring"/g)).toBe(2);
    expect(count(markup, /data-testid="token-turn-ring"/g)).toBe(1);
    expect(count(markup, /data-testid="token-label"/g)).toBe(2);

    // Токены → ghost → focused → подписи; подпись сдвинута с выноской.
    expect(markup.indexOf('data-layer="ghosts"')).toBeGreaterThan(
      markup.indexOf('data-layer="tokens"'),
    );
    expect(markup.indexOf('data-layer="focused"')).toBeGreaterThan(
      markup.indexOf('data-layer="ghosts"'),
    );
    expect(markup.indexOf('data-layer="labels"')).toBeGreaterThan(
      markup.indexOf('data-layer="focused"'),
    );
    const labels = layer(markup, 'labels');
    expect(labels).toMatch(
      /<text data-testid="token-label" x="[^"]+" y="[^"]+"/,
    );
    expect(labels).toMatch(
      /data-testid="token-label"[^>]*data-token-label-for="tk_b"[^>]*data-label-moved="true"/,
    );
    expect(labels).toMatch(
      /data-testid="token-label-leader" data-token-label-for="tk_b"/,
    );
    expect(labels.indexOf('token-label-leader')).toBeLessThan(
      labels.indexOf('data-testid="token-label"'),
    );
    expect(markup).toContain('>Drowned sentinel</text>');
  });

  it('скрытый задний токен: обычный маркер остаётся, у ghost маркера нет', () => {
    const markup = render(
      model([
        token({ id: 'tk_a', label: 'Shaman', x: 9, y: 8, visible: false }),
        token({ id: 'tk_b', label: 'Guard', x: 9.5, y: 8 }),
      ]),
    );
    expect(count(markup, /data-testid="token-hidden-marker"/g)).toBe(1);
    const tokens = layer(markup, 'tokens');
    expect(tokens).toContain('data-testid="token-hidden-marker"');
    expect(tokens).toMatch(/data-token-id="tk_a"[^>]*data-overlap="token"/);
    const ghosts = layer(markup, 'ghosts');
    expect(ghosts).toContain('token-ghost-base');
    expect(ghosts).not.toContain('token-hidden-marker');
    expect(count(markup, /data-token-id=/g)).toBe(2);
  });
});

describe('SceneSvg: focused — подъём, притухание и рамка выделения', () => {
  it('focused задний поднимается наверх, передний тускнеет до 0.55, ghost исчезает', () => {
    const markup = render(model(), {
      selectedTokenIds: ['tk_a'],
      turnTokenId: 'tk_a',
    });
    expect(markup).toContain('data-focused-token-ids="tk_a"');
    const focused = layer(markup, 'focused');
    expect(focused).toMatch(/data-token-id="tk_a"[^>]*data-focused="true"/);
    expect(focused).not.toMatch(/data-token-id="tk_a"[^>]*data-overlap=/);
    expect(focused).toContain('data-testid="token-turn-ring"');
    const tokens = layer(markup, 'tokens');
    expect(tokens).not.toContain('data-token-id="tk_a"');
    expect(tokens).toMatch(
      /data-token-id="tk_b"[^>]*data-dimmed="true"[^>]*opacity="0\.55"/,
    );
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(0);
    expect(markup).not.toContain('data-overlap=');

    // Подпись focused остаётся на месте, подпись притушенного соседа уходит
    // вниз с выноской.
    const labels = layer(markup, 'labels');
    expect(labels).toMatch(
      /data-testid="token-label"[^>]*data-token-label-for="tk_a"[^>]*>/,
    );
    expect(labels).not.toMatch(
      /data-token-label-for="tk_a"[^>]*data-label-moved="true"/,
    );
    expect(labels).toMatch(
      /data-testid="token-label-leader" data-token-label-for="tk_b"/,
    );
    expect(count(markup, /data-label-moved="true"/g)).toBe(1);

    // Рамка выделения остаётся после токенов и подписей.
    expect(count(markup, /data-testid="token-selection"/g)).toBe(1);
    expect(markup.indexOf('data-testid="token-selection"')).toBeGreaterThan(
      markup.indexOf('data-layer="labels"'),
    );
  });

  it('hovered поднимает задний токен так же, как выделение', () => {
    const markup = render(model(), { hoveredTokenId: 'tk_a' });
    expect(markup).toContain('data-focused-token-ids="tk_a"');
    expect(layer(markup, 'focused')).toMatch(
      /data-token-id="tk_a"[^>]*data-focused="true"/,
    );
    expect(layer(markup, 'tokens')).toMatch(
      /data-token-id="tk_b"[^>]*data-dimmed="true"/,
    );
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(0);
  });

  it('фокус на переднем: задний остаётся призраком, тушить некого', () => {
    const markup = render(model(), { selectedTokenIds: ['tk_b'] });
    const ghosts = layer(markup, 'ghosts');
    expect(ghosts).toMatch(/data-ghost-token-id="tk_a"/);
    expect(ghosts).not.toContain('data-ghost-token-id="tk_b"');
    expect(layer(markup, 'focused')).toMatch(
      /data-token-id="tk_b"[^>]*data-focused="true"/,
    );
    expect(markup).not.toContain('data-dimmed=');
    expect(layer(markup, 'tokens')).not.toContain('data-dimmed="true"');
  });
});

describe('SceneSvg: cinematic и скос', () => {
  it('cinematic без фокуса: ни ghost, ни overlap/dim, подписи всё равно разводятся', () => {
    const markup = render(model(), { occlusionMode: 'cinematic' });
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(0);
    expect(markup).not.toContain('data-overlap=');
    expect(markup).not.toContain('data-dimmed=');
    expect(markup).not.toContain('data-focused=');
    expect(count(markup, /data-token-id=/g)).toBe(2);
    expect(count(markup, /data-label-moved="true"/g)).toBe(1);
    expect(markup).toContain('data-testid="token-label-leader"');
  });

  it('cinematic с фокусом: focused поднят, передний тускнеет, ghost нет', () => {
    const markup = render(model(), {
      occlusionMode: 'cinematic',
      selectedTokenIds: ['tk_a'],
    });
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(0);
    expect(layer(markup, 'focused')).toMatch(
      /data-token-id="tk_a"[^>]*data-focused="true"/,
    );
    expect(layer(markup, 'tokens')).toMatch(
      /data-token-id="tk_b"[^>]*data-dimmed="true"[^>]*opacity="0\.55"/,
    );
  });

  it('skew: тот же порядок/ghost/подписи под матрицей 30°', () => {
    const markup = render(model(), { view: 'skew' });
    expect(markup).toContain('data-view="skew"');
    expect(markup).toContain(`transform="${SKEW_MATRIX}"`);
    expect(markup).toContain('data-occlusion-mode="tactical"');
    expect(count(markup, /data-testid="token-ghost"/g)).toBe(1);
    expect(layer(markup, 'ghosts')).toContain('data-ghost-token-id="tk_a"');
    expect(layer(markup, 'labels')).toContain('token-label-leader');
    expect(count(markup, /data-token-id=/g)).toBe(2);
  });
});
