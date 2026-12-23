import { describe, expect, it } from 'vitest';

import {
  computeDioramaOcclusion,
  dioramaObjects,
  isoProject,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  AFFINE_OCCLUSION_TOKEN,
  AFFINE_WALL_RECT,
  affineDioramaMarkup,
  affineModel,
  attrValue,
  rotateMatrix,
  textTagByContent,
  translateMatrix,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: AFFINE DIORAMA OCCLUSION ───────────────────────────────────
 * Перекрытия и аура на трансформированной стене: грани стен уже мировые (из
 * `dioramaObjects`), поэтому тактический cutaway/ghost, focused-аура и
 * cinematic-режим считаются по тем же видимым граням без отдельной ветки.
 * Заодно — разводка подписей с матрицами (выноска от мирового якоря).
 */

const TOKEN = AFFINE_OCCLUSION_TOKEN;

/** Стена-экран 4…8 × 5…6, повёрнутая на 90° вокруг своего центра. */
const WALL_ROTATED: ScenePrimitive = {
  ...AFFINE_WALL_RECT,
  matrix: rotateMatrix(90, { x: 6, y: 5.5 }),
};

describe('диорама: D68/D69 с трансформированной стеной', () => {
  it('tactical: стена закрывает карточку — cutaway и ghost с причиной wall', () => {
    // Контроль: identity-стена даёт ~57% покрытия и один срез.
    const identity = computeDioramaOcclusion(
      dioramaObjects(affineModel([AFFINE_WALL_RECT], [TOKEN])),
      {},
    );
    expect(identity.tokens.tk_a.ghost).toBe(true);
    expect(identity.tokens.tk_a.reason).toBe('wall');
    expect(identity.tokens.tk_a.wallCoverage).toBeCloseTo(0.57, 2);

    const scene = affineModel([WALL_ROTATED], [TOKEN]);
    const occlusion = computeDioramaOcclusion(dioramaObjects(scene), {});
    expect(occlusion.tokens.tk_a.ghost).toBe(true);
    expect(occlusion.tokens.tk_a.reason).toBe('wall');
    expect(occlusion.tokens.tk_a.wallCoverage).toBeGreaterThanOrEqual(0.12);
    // Мировые рёбра стены: срезаны те, что реально закрывают карточку.
    expect(occlusion.walls['sp_wall:s0'].cutaway).toBe('auto');
    expect(occlusion.walls['sp_wall:s0'].opacity).toBeCloseTo(0.3, 6);
    expect(occlusion.walls['sp_wall:s2'].cutaway).toBe('auto');

    const markup = affineDioramaMarkup([WALL_ROTATED], [TOKEN], {
      turnTokenId: 'tk_a',
    });
    expect(markup).toContain('data-occluded="wall"');
    expect(markup).toMatch(
      /data-wall-id="sp_wall:s0" data-cutaway="true"[^>]*opacity="0\.3"/,
    );
    expect((markup.match(/data-cutaway="true"/gu) ?? []).length).toBe(2);
    // Призрак — отдельный элемент без второго data-token-id.
    expect(
      (markup.match(/data-testid="diorama-token-ghost"/gu) ?? []).length,
    ).toBe(1);
    expect((markup.match(/data-token-id=/gu) ?? []).length).toBe(1);
    expect(markup).toMatch(
      /data-testid="diorama-token-ghost"[^>]*data-ghost-token-id="tk_a"[^>]*data-ghost-reason="wall"/,
    );
  });

  it('focused: стена не срезается, получает ауру вокруг токена (D69)', () => {
    const markup = affineDioramaMarkup([WALL_ROTATED], [TOKEN], {
      focusTokenIds: ['tk_a'],
    });
    expect((markup.match(/data-cutaway="true"/gu) ?? []).length).toBe(0);
    expect(markup).not.toContain('diorama-token-ghost');
    expect(markup).toMatch(/data-wall-id="sp_wall:s0"[^>]*data-aura="true"/);
    expect(markup).toContain('data-aura-for="tk_a"');
    expect((markup.match(/data-aura="true"/gu) ?? []).length).toBe(5);
    expect(markup).toContain('data-testid="diorama-aura-mask"');
    expect(markup).toContain('data-testid="diorama-aura-gradient"');
  });

  it('cinematic без фокуса: ни cutaway, ни призраков', () => {
    const markup = affineDioramaMarkup([WALL_ROTATED], [TOKEN], {
      occlusionMode: 'cinematic',
    });
    expect((markup.match(/data-cutaway="true"/gu) ?? []).length).toBe(0);
    expect(markup).not.toContain('diorama-token-ghost');
    expect(markup).toContain('data-occlusion-mode="cinematic"');
  });

  it('подписи с матрицами разводятся, выноска — от мирового якоря', () => {
    const first: ScenePrimitive = {
      id: 'sp_T1',
      kind: 'label',
      x: 6,
      y: 6,
      text: 'Alpha',
      opacity: 1,
      matrix: translateMatrix(0, 0),
    };
    const second: ScenePrimitive = {
      id: 'sp_T2',
      kind: 'label',
      x: 8,
      y: 8,
      text: 'Beta',
      opacity: 1,
      matrix: translateMatrix(-2, -2),
    };
    const markup = affineDioramaMarkup([first, second]);
    const beta = textTagByContent(markup, 'Beta');
    const alpha = textTagByContent(markup, 'Alpha');
    expect(attrValue(alpha, 'data-label-moved')).toBeUndefined();
    expect(attrValue(beta, 'data-label-moved')).toBe('true');
    expect(attrValue(beta, 'x')).toBe('0');
    const leader = /<line data-testid="diorama-label-leader"[^>]*>/u.exec(
      markup,
    )?.[0];
    expect(leader).toBeDefined();
    expect(attrValue(leader ?? '', 'data-leader-for')).toBe('label-sp_T2');
    expect(Number(attrValue(leader ?? '', 'x1'))).toBeCloseTo(0, 2);
    expect(Number(attrValue(leader ?? '', 'y1'))).toBeCloseTo(
      isoProject(6, 6).y,
      2,
    );
  });
});
