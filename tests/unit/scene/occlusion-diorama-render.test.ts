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
 * ─── LANDMARK: DIORAMA OCCLUSION RENDER ───────────────────────────────────
 * Разметка Fallout-среза: авто-cutaway стен и призраки перекрытых токенов,
 * поднятый focused-токен, притушенные передние, аура-маска вокруг focused
 * вместо cutaway 0.12 и подписи с выносками. Считаем именно контрактные
 * testid/атрибуты, на которые опираются visual и фикстура: ghost не получает
 * `data-token-id`, focused не дублируется, mask висит только на стенах.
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
};

const PAIR_NAMES: Array<Pick<SceneToken, 'id' | 'label' | 'x' | 'y'>> = [
  { id: 'tk_a', label: 'Drowned guard', x: 9, y: 8 },
  { id: 'tk_b', label: 'Drowned sentinel', x: 9.5, y: 8 },
];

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

function ghostReasonOf(markup: string, tokenId: string): string | null {
  const match = new RegExp(
    `data-testid="diorama-token-ghost"[^>]*data-ghost-token-id="${tokenId}"[^>]*data-ghost-reason="([^"]+)"`,
  ).exec(markup);
  return match?.[1] ?? null;
}

describe('DioramaSvg: режим и фокус на корне', () => {
  it('data-occlusion-mode всегда на svg; tactical по умолчанию, cinematic по пропсу', () => {
    const scene = model([token({ id: 'tk_a', x: 5, y: 4 })], [WALL_RECT]);
    const tactical = render(scene);
    expect(tactical).toContain('data-occlusion-mode="tactical"');
    expect(tactical).not.toContain('data-focused-token-ids');
    const cinematic = render(scene, { occlusionMode: 'cinematic' });
    expect(cinematic).toContain('data-occlusion-mode="cinematic"');
    expect(cinematic).not.toContain('data-focused-token-ids');
  });

  it('data-focused-token-ids: focusTokenIds, затем hovered, без дублей', () => {
    const scene = model([
      token({ id: 'tk_a', x: 5, y: 4 }),
      token({ id: 'tk_b', x: 5, y: 4.5 }),
    ]);
    const focused = render(scene, {
      focusTokenIds: ['tk_b'],
      hoveredTokenId: 'tk_a',
    });
    expect(focused).toContain('data-focused-token-ids="tk_b,tk_a"');
    const hoveredOnly = render(scene, { hoveredTokenId: 'tk_a' });
    expect(hoveredOnly).toContain('data-focused-token-ids="tk_a"');
    // Неизвестный id не попадает в фокус и не ломает разметку.
    const unknown = render(scene, { focusTokenIds: ['tk_nope'] });
    expect(unknown).not.toContain('data-focused-token-ids');
  });
});

describe('DioramaSvg: tactical — cutaway, призраки и перекрытия', () => {
  it('стена режет карточку: cutaway 0.3, ghost reason wall, без дублей data-token-id', () => {
    const markup = render(
      model([token({ id: 'tk_a', x: 5, y: 4 })], [WALL_RECT]),
      { turnTokenId: 'tk_a' },
    );
    expect(markup).toContain('data-testid="diorama-wall"');
    expect(markup).toMatch(
      /data-wall-id="sp_wall:s0" data-cutaway="true"[^>]*opacity="0\.3"/,
    );
    expect(markup).toMatch(
      /data-testid="diorama-token" data-token-id="tk_a"[^>]*data-occluded="wall"/,
    );
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(1);
    expect(count(markup, /data-token-id=/g)).toBe(1);

    // Ghost — отдельный элемент в слое ghosts, без data-token-id и со своими
    // testid'ами; обычные HP/ход-кольца остаются за настоящим токеном.
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(1);
    expect(ghostReasonOf(markup, 'tk_a')).toBe('wall');
    expect(markup).toMatch(
      /data-testid="diorama-token-ghost"[^>]*data-ghost-token-id="tk_a"[^>]*opacity="0\.38"/,
    );
    const ghosts = layer(markup, 'ghosts');
    expect(ghosts).not.toContain('data-token-id');
    for (const testId of [
      'diorama-ghost-base',
      'diorama-ghost-card',
      'diorama-ghost-hp-ring',
      'diorama-ghost-hp-arc',
      'diorama-ghost-turn-ring',
    ]) {
      expect(ghosts).toContain(`data-testid="${testId}"`);
    }
    expect(count(markup, /data-testid="diorama-token-hp-ring"/g)).toBe(1);
    expect(count(markup, /data-testid="diorama-token-turn-ring"/g)).toBe(1);
    // Без фокуса ауры и маски нет: разметка совпадает с авто-режимом.
    expect(markup).not.toContain('data-aura');
    expect(markup).not.toContain('diorama-aura-mask');
    expect(markup).not.toContain('mask="url(');
    // Слои: objects → ghosts → focused → labels.
    expect(markup.indexOf('data-layer="ghosts"')).toBeGreaterThan(
      markup.indexOf('data-layer="objects"'),
    );
    expect(markup.indexOf('data-layer="focused"')).toBeGreaterThan(
      markup.indexOf('data-layer="ghosts"'),
    );
    expect(markup.indexOf('data-layer="labels"')).toBeGreaterThan(
      markup.indexOf('data-layer="focused"'),
    );
  });

  it('перекрытие токенов: задний ghost reason token, передний цельный', () => {
    const scene = model(PAIR_NAMES.map((item) => token(item)));
    const markup = render(scene);
    expect(markup).toMatch(/data-token-id="tk_a"[^>]*data-occluded="token"/);
    expect(markup).not.toMatch(/data-token-id="tk_b"[^>]*data-occluded=/);
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(2);
    expect(count(markup, /data-token-id=/g)).toBe(2);
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(1);
    expect(ghostReasonOf(markup, 'tk_a')).toBe('token');
    expect(ghostReasonOf(markup, 'tk_b')).toBeNull();
  });

  it('стена + токен: reason wall+token; подписи сдвигаются с выноской', () => {
    const scene = model(
      [
        token({ id: 'tk_a', label: 'Drowned guard', x: 5, y: 4 }),
        token({ id: 'tk_b', label: 'Drowned sentinel', x: 5, y: 4.5 }),
      ],
      [WALL_RECT],
    );
    const markup = render(scene);
    expect(ghostReasonOf(markup, 'tk_a')).toBe('wall+token');
    expect(ghostReasonOf(markup, 'tk_b')).toBe('wall');
    expect(markup).toMatch(
      /data-token-id="tk_a"[^>]*data-occluded="wall\+token"/,
    );
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(2);
    expect(count(markup, /data-token-id=/g)).toBe(2);

    // Подписи токенов — в верхнем слое; сдвинутая помечена data-label-moved,
    // выноска идёт от исходного якоря к сдвинутой подписи.
    expect(count(markup, /data-testid="diorama-token-label"/g)).toBe(2);
    expect(markup).toMatch(
      /data-testid="diorama-token-label"[^>]*data-label-moved="true"/,
    );
    const labels = layer(markup, 'labels');
    expect(labels).toContain('data-testid="diorama-label-leader"');
    expect(labels).toMatch(
      /data-testid="diorama-label-leader"[^>]*data-leader-for="tk_b"/,
    );
    expect(labels.indexOf('diorama-label-leader')).toBeLessThan(
      labels.indexOf('data-testid="diorama-token-label"'),
    );
  });
});

describe('DioramaSvg: focused — подъём, притухание и аура вместо cutaway 0.12', () => {
  const tokens = [
    token({ id: 'tk_a', label: 'A', x: 5, y: 4 }),
    token({ id: 'tk_b', label: 'B', x: 5, y: 4.5 }),
  ];

  it('focused рисуется один раз в верхнем слое; передний тускнеет и остаётся ghost; стена — auto 0.3 + аура, не 0.12', () => {
    const markup = render(model(tokens, [WALL_RECT]), {
      focusTokenIds: ['tk_a'],
      turnTokenId: 'tk_a',
    });
    expect(markup).toContain('data-focused-token-ids="tk_a"');
    expect(markup).toContain('data-aura-focus-ids="tk_a"');
    expect(count(markup, /data-token-id=/g)).toBe(2);
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(2);
    const focused = layer(markup, 'focused');
    expect(focused).toMatch(
      /data-testid="diorama-token" data-token-id="tk_a"[^>]*data-focused="true"/,
    );
    expect(focused).toContain('data-testid="diorama-token-turn-ring"');
    // Focused не остаётся в objects и не получает призрака.
    expect(layer(markup, 'objects')).not.toContain('data-token-id="tk_a"');
    expect(ghostReasonOf(markup, 'tk_a')).toBeNull();

    // Передний tk_b перекрывает focused-карточку → dim 0.55 и остаётся
    // призраком (он сам за стеной) в tactical.
    expect(markup).toMatch(
      /data-token-id="tk_b"[^>]*data-dimmed="true"[^>]*data-occluded="wall"[^>]*opacity="0\.55"/,
    );
    expect(ghostReasonOf(markup, 'tk_b')).toBe('wall');
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(1);

    // s0/s2 закрывают не-focused tk_b → одновременно auto-cutaway (0.3) и
    // аура-маска; прежнего focused-cutaway 0.12 больше нет.
    for (const id of ['sp_wall:s0', 'sp_wall:s2']) {
      expect(markup).toMatch(
        new RegExp(
          `data-wall-id="${id}" data-cutaway="true" data-cutaway-kind="auto" data-aura="true" data-aura-for="tk_a" mask="url\\(#diorama-aura-sc_AAAAAAAAAA\\)"[^>]*opacity="0\\.3"`,
        ),
      );
    }
    expect(markup).not.toContain('opacity="0.12"');
    expect(markup).not.toContain('data-cutaway-kind="focus"');
  });

  it('hovered поднимает токен так же, как focusTokenIds; без стен ауры нет', () => {
    const scene = model(PAIR_NAMES.map((item) => token(item)));
    const markup = render(scene, { hoveredTokenId: 'tk_b' });
    expect(markup).toContain('data-focused-token-ids="tk_b"');
    expect(markup).not.toContain('data-aura-focus-ids');
    expect(markup).not.toContain('diorama-aura-mask');
    expect(markup).not.toContain('data-aura=');
    const focused = layer(markup, 'focused');
    expect(focused).toMatch(
      /data-testid="diorama-token" data-token-id="tk_b"[^>]*data-focused="true"/,
    );
    // Задний tk_a остаётся призраком: его никто не поднимал.
    expect(ghostReasonOf(markup, 'tk_a')).toBe('token');
    expect(ghostReasonOf(markup, 'tk_b')).toBeNull();
  });
});

describe('DioramaSvg: cinematic — без фокуса всё цельное, с фокусом только focused-логика и аура', () => {
  const tokens = [
    token({ id: 'tk_a', label: 'A', x: 5, y: 4 }),
    token({ id: 'tk_b', label: 'B', x: 5, y: 4.5 }),
  ];

  it('cinematic без фокуса: нет ghost, cutaway, ауры и occluded/dim/focused', () => {
    const markup = render(model(tokens, [WALL_RECT]), {
      occlusionMode: 'cinematic',
    });
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(0);
    expect(markup).not.toContain('data-cutaway=');
    expect(markup).not.toContain('data-occluded=');
    expect(markup).not.toContain('data-dimmed=');
    expect(markup).not.toContain('data-focused=');
    expect(markup).not.toContain('data-aura=');
    expect(markup).not.toContain('data-aura-focus-ids');
    expect(markup).not.toContain('data-focused-token-ids');
    expect(markup).not.toContain('diorama-aura-mask');
    expect(markup).not.toContain('mask="url(');
    // Стена остаётся цельной: opacity исходная (1), не 0.3/0.12.
    expect(markup).toMatch(/data-wall-id="sp_wall:s0"[^>]*opacity="1"/);
    expect(count(markup, /data-testid="diorama-token"/g)).toBe(2);
  });

  it('cinematic с фокусом: стены цельные + аура, передний тускнеет, ghost и cutaway нет', () => {
    const markup = render(model(tokens, [WALL_RECT]), {
      occlusionMode: 'cinematic',
      focusTokenIds: ['tk_a'],
    });
    expect(count(markup, /data-testid="diorama-token-ghost"/g)).toBe(0);
    expect(markup).not.toContain('data-occluded=');
    expect(markup).not.toContain('data-cutaway=');
    expect(markup).toContain('data-focused-token-ids="tk_a"');
    expect(markup).toContain('data-aura-focus-ids="tk_a"');
    expect(count(markup, /data-testid="diorama-aura-mask"/g)).toBe(1);
    // s0 и s2 рисуются после focused → аура; авто-среза в cinematic нет.
    for (const id of ['sp_wall:s0', 'sp_wall:s2']) {
      expect(markup).toMatch(
        new RegExp(
          `data-wall-id="${id}" data-aura="true" data-aura-for="tk_a" mask="url\\(#diorama-aura-sc_AAAAAAAAAA\\)"[^>]*opacity="1"`,
        ),
      );
    }
    expect(markup).toMatch(
      /data-token-id="tk_b"[^>]*data-dimmed="true"[^>]*opacity="0\.55"/,
    );
    const focused = layer(markup, 'focused');
    expect(focused).toContain('data-token-id="tk_a"');
    expect(focused).toContain('data-focused="true"');
  });
});
