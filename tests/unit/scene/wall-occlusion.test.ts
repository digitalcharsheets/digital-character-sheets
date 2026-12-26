import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  computeDioramaOcclusion,
  dioramaObjects,
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import { svgLayer } from '@tests/support/scene-svg-layer';

/**
 * Стена — преграда на ТВ при выключенном рентгене (cinematic):
 *  - flat/skew: стены рисуются отдельным слоем поверх обычных токенов;
 *  - диорама: порядок «перед/за стеной» исправляет приблизительную глубину
 *    длинных сегментов — токен за стеной/на стене уходит под неё, а токен
 *    перед стеной остаётся поверх;
 *  - tactical (рентген включён) сохраняет прежний порядок и авто-срез.
 */

const WALL: ScenePrimitive = {
  id: 'sp_AAAAAAAAAA',
  kind: 'polyline',
  role: 'wall',
  opacity: 1,
  points: [
    { x: 5, y: 0 },
    { x: 5, y: 10 },
  ],
};

function token(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

function renderFlat(
  scene: SceneRecord,
  props: {
    occlusionMode?: 'tactical' | 'cinematic';
    selectedTokenIds?: string[];
  } = {},
): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, {
      scene: toRenderModelFromRecord(scene),
      ...props,
    }),
  );
}

const BEHIND = token({ id: 'tk_behind', x: 3.75, y: 8.5, label: 'За стеной' });
const ON_WALL = token({ id: 'tk_on', x: 4.5, y: 5, label: 'На стене' });
const FRONT = token({
  id: 'tk_front',
  x: 5.25,
  y: 0,
  size: 2,
  label: 'Перед стеной',
});
const FRONT_NEAR = token({
  id: 'tk_front_near',
  x: 5,
  y: 4,
  size: 3,
  label: 'Перед стеной, клетка заходит на стену',
});

function dioramaScene(tokens: SceneToken[]): SceneRecord {
  return makeTestScene({ primitives: [WALL], tokens });
}

describe('flat/skew: стены поверх токенов в cinematic', () => {
  const scene = makeTestScene({
    primitives: [WALL],
    tokens: [BEHIND, ON_WALL],
  });

  it('tactical: слоя wall-overlay нет, стена до токенов (как раньше)', () => {
    const markup = renderFlat(scene);
    expect(markup).toContain('data-occlusion-mode="tactical"');
    expect(markup).not.toContain('data-layer="wall-overlay"');
    expect(markup.indexOf('data-primitive-id="sp_AAAAAAAAAA"')).toBeLessThan(
      markup.indexOf('data-layer="tokens"'),
    );
  });

  it('cinematic: стена рисуется после обычных токенов, перед focused и подписями', () => {
    const markup = renderFlat(scene, {
      occlusionMode: 'cinematic',
      selectedTokenIds: ['tk_on'],
    });
    expect(markup).toContain('data-occlusion-mode="cinematic"');
    const tokens = svgLayer(markup, 'tokens');
    const overlay = svgLayer(markup, 'wall-overlay');
    expect(tokens).toContain('data-token-id="tk_behind"');
    // В overlay — именно стена (фигура с role wall), а не токены.
    expect(overlay).toContain('data-primitive-id="sp_AAAAAAAAAA"');
    expect(overlay).not.toContain('data-token-id=');
    expect(markup.indexOf('data-layer="tokens"')).toBeLessThan(
      markup.indexOf('data-layer="wall-overlay"'),
    );
    expect(markup.indexOf('data-layer="wall-overlay"')).toBeLessThan(
      markup.indexOf('data-layer="focused"'),
    );
    // focused-токен остаётся выше стены (выбранный токен «выходит вперёд»).
    expect(svgLayer(markup, 'focused')).toContain('data-token-id="tk_on"');
    expect(markup.indexOf('data-layer="focused"')).toBeLessThan(
      markup.indexOf('data-layer="labels"'),
    );
  });

  it('skew: тот же слой wall-overlay в cinematic', () => {
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: toRenderModelFromRecord(scene),
        view: 'skew',
        occlusionMode: 'cinematic',
      }),
    );
    expect(markup).toContain('data-layer="wall-overlay"');
    expect(markup.indexOf('data-layer="tokens"')).toBeLessThan(
      markup.indexOf('data-layer="wall-overlay"'),
    );
  });
});

describe('диорама: порядок «перед/за стеной» в cinematic', () => {
  function orderOf(tokens: SceneToken[], mode: 'tactical' | 'cinematic') {
    const objects = dioramaObjects(
      toRenderModelFromRecord(dioramaScene(tokens)),
    );
    const byId = new Map(objects.map((object) => [object.id, object]));
    const order = computeDioramaOcclusion(objects, { mode }).order;
    return {
      objects,
      order,
      indexOf: (id: string) => order.indexOf(id),
      baseIndexOf: (id: string) => objects.findIndex((o) => o.id === id),
      wallId: 'sp_AAAAAAAAAA:s0',
      objectsById: byId,
    };
  }

  it('токен за стеной у дальнего конца: в cinematic уходит под стену', () => {
    const info = orderOf([BEHIND], 'cinematic');
    // Базовая глубина ставит длинную стену раньше токена (её центр ближе),
    // поэтому без исправления токен рисовался бы поверх.
    expect(info.baseIndexOf('tk_behind')).toBeGreaterThan(
      info.baseIndexOf(info.wallId),
    );
    expect(info.indexOf('tk_behind')).toBeLessThan(info.indexOf(info.wallId));

    const tactical = orderOf([BEHIND], 'tactical');
    expect(tactical.indexOf('tk_behind')).toBeGreaterThan(
      tactical.indexOf(tactical.wallId),
    );
  });

  it('токен перед стеной у ближнего конца: в cinematic остаётся поверх', () => {
    const info = orderOf([FRONT], 'cinematic');
    expect(info.baseIndexOf('tk_front')).toBeLessThan(
      info.baseIndexOf(info.wallId),
    );
    expect(info.indexOf(info.wallId)).toBeLessThan(info.indexOf('tk_front'));
  });

  it('legacy-токен центром на стене: стена перекрывает его в cinematic', () => {
    const info = orderOf([ON_WALL], 'cinematic');
    expect(info.indexOf('tk_on')).toBeLessThan(info.indexOf(info.wallId));
    // В tactical порядок прежний.
    const tactical = orderOf([ON_WALL], 'tactical');
    expect(tactical.indexOf('tk_on')).toBeGreaterThan(
      tactical.indexOf(tactical.wallId),
    );
  });

  it('токен 3×3 перед стеной, клетка заходит на стену: остаётся поверх', () => {
    const info = orderOf([FRONT_NEAR], 'cinematic');
    expect(info.indexOf(info.wallId)).toBeLessThan(
      info.indexOf('tk_front_near'),
    );
  });

  it('focused-токен за стеной получает ауру на стене в cinematic', () => {
    const objects = dioramaObjects(
      toRenderModelFromRecord(dioramaScene([BEHIND])),
    );
    const occ = computeDioramaOcclusion(objects, {
      mode: 'cinematic',
      focusTokenIds: ['tk_behind'],
    });
    expect(occ.auraWallIds).toContain('sp_AAAAAAAAAA:s0');
    expect(occ.focusedTokenIds).toEqual(['tk_behind']);
    expect(occ.ghostedTokenIds).toEqual([]);
  });

  it('DioramaSvg рисует токен за стеной до стены в objects-слое (cinematic)', () => {
    const markup = renderToStaticMarkup(
      createElement(DioramaSvg, {
        scene: toRenderModelFromRecord(dioramaScene([BEHIND])),
        occlusionMode: 'cinematic',
      }),
    );
    const objectsStart = markup.indexOf('data-layer="objects"');
    const objects = markup.slice(
      objectsStart,
      markup.indexOf('data-layer="focused"', objectsStart),
    );
    expect(objects.indexOf('data-token-id="tk_behind"')).toBeGreaterThan(-1);
    expect(objects.indexOf('data-wall-id="sp_AAAAAAAAAA:s0"')).toBeGreaterThan(
      -1,
    );
    expect(objects.indexOf('data-token-id="tk_behind"')).toBeLessThan(
      objects.indexOf('data-wall-id="sp_AAAAAAAAAA:s0"'),
    );
  });
});
