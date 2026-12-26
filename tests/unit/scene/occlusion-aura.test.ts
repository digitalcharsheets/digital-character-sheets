import { describe, expect, it } from 'vitest';

import {
  computeDioramaOcclusion,
  dioramaObjects,
  parseSceneValue,
  rectToPolygon,
  toRenderModelFromRecord,
  type DioramaOcclusionObject,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  OCCLUSION_EXPECTED as EXP,
  OCCLUSION_PRIMITIVE_IDS as ID,
  OCCLUSION_RECORD,
  OCCLUSION_TOKEN_IDS as TK,
} from '@tests/support/scene-occlusion';

/**
 * ─── LANDMARK: OCCLUSION AURA ─────────────────────────────────────────────
 * Гибрид focused-токена: стены, рисующиеся после него, не срезаются до 0.12,
 * а остаются почти цельными и получают ауру-маску; авто-cutaway (×0.3) и
 * призраки остаются только для НЕ-focused токенов в tactical. Здесь модель
 * (focused → аура, auto без фокуса, cinematic, auto+aura, несколько focused)
 * и фактическое поведение фикстуры «Twilight wharf» на ТВ, где фокус — ход.
 * Разметка маски — в `occlusion-aura-render.test.ts`.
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
    showHp: false,
    ...overrides,
  };
}

function dioramaOcclusion(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [WALL_RECT],
  options: Parameters<typeof computeDioramaOcclusion>[1] = {},
) {
  return computeDioramaOcclusion(
    dioramaObjects(
      toRenderModelFromRecord(makeTestScene({ tokens, primitives })),
    ),
    options,
  );
}

function syntheticToken(
  id: string,
  depth: number,
  card = { x: 0, y: 0, width: 100, height: 100 },
): DioramaOcclusionObject {
  return { kind: 'token', id, depth, token: { id }, geometry: { card } };
}

function syntheticWall(
  id: string,
  depth: number,
  rect: { x: number; y: number; width: number; height: number },
  opacity = 1,
): DioramaOcclusionObject {
  return {
    kind: 'wall',
    id,
    depth,
    opacity,
    faces: [{ kind: 'top', points: rectToPolygon(rect) }],
  };
}

describe('occlusion: аура focused-токена (модель)', () => {
  it('focused: стена перед ним получает ауру (не cutaway 0.12), focused не ghost', () => {
    const occ = dioramaOcclusion(
      [token({ id: 'tk_a', x: 5, y: 4 })],
      [WALL_RECT],
      { focusTokenIds: ['tk_a'], mode: 'tactical' },
    );
    expect(occ.focusedTokenIds).toEqual(['tk_a']);
    expect(occ.tokens.tk_a.focused).toBe(true);
    expect(occ.tokens.tk_a.ghost).toBe(false);
    expect(occ.tokens.tk_a.reason).toBeNull();
    expect(occ.ghostedTokenIds).toEqual([]);
    expect(occ.raisedTokenIds).toEqual(['tk_a']);
    expect(occ.dimmedTokenIds).toEqual([]);
    expect(occ.auraFocusIds).toEqual(['tk_a']);
    expect(occ.auraWallIds).toContain('sp_wall:s0');
    expect(occ.auraWallIds).toContain('sp_wall:s2');
    // Стена позади focused-токена ауры не получает.
    expect(occ.auraWallIds).not.toContain('sp_wall:s3');
    expect(occ.walls['sp_wall:s0']).toEqual({
      cutaway: null,
      aura: true,
      auraFor: ['tk_a'],
      opacity: 1,
    });
    expect(occ.walls['sp_wall:s2']).toEqual({
      cutaway: null,
      aura: true,
      auraFor: ['tk_a'],
      opacity: 1,
    });
    expect(occ.walls['sp_wall:s3']).toEqual({
      cutaway: null,
      aura: false,
      auraFor: [],
      opacity: 1,
    });
    // Ни одна аура-стена не срезана до 0.12/0.3: гасит только маска.
    for (const id of occ.auraWallIds) {
      expect(occ.walls[id].cutaway, `cutaway ${id}`).toBeNull();
      expect(occ.walls[id].opacity, `opacity ${id}`).toBe(1);
    }
  });

  it('стена перед focused и не-focused: авто-срез 0.3 + аура; передний тускнеет и остаётся призраком', () => {
    const tokens = [
      token({ id: 'tk_a', x: 5, y: 4 }),
      token({ id: 'tk_b', x: 5, y: 4.5 }),
    ];
    const focus = dioramaOcclusion(tokens, [WALL_RECT], {
      focusTokenIds: ['tk_a'],
      mode: 'tactical',
    });
    expect(focus.focusedTokenIds).toEqual(['tk_a']);
    expect(focus.tokens.tk_a.focused).toBe(true);
    expect(focus.tokens.tk_a.ghost).toBe(false);
    expect(focus.tokens.tk_a.reason).toBeNull();
    expect(focus.tokens.tk_b.ghost).toBe(true);
    expect(focus.tokens.tk_b.reason).toBe('wall');
    expect(focus.tokens.tk_b.dimmed).toBe(true);
    expect(focus.dimmedTokenIds).toEqual(['tk_b']);
    expect(focus.ghostedTokenIds).toEqual(['tk_b']);
    expect(focus.auraFocusIds).toEqual(['tk_a']);
    // s0 и s2 закрывают не-focused tk_b, поэтому одновременно auto и аура.
    for (const id of ['sp_wall:s0', 'sp_wall:s2']) {
      expect(focus.walls[id]).toEqual({
        cutaway: 'auto',
        aura: true,
        auraFor: ['tk_a'],
        opacity: 0.3,
      });
    }

    // hovered — тот же фокус; порядок «focus, затем hovered» виден в ids.
    const hovered = dioramaOcclusion(tokens, [WALL_RECT], {
      focusTokenIds: ['tk_b'],
      hoveredTokenId: 'tk_a',
      mode: 'cinematic',
    });
    expect(hovered.focusedTokenIds).toEqual(['tk_b', 'tk_a']);
    expect(hovered.auraFocusIds).toEqual(['tk_b', 'tk_a']);
    expect(hovered.walls['sp_wall:s0'].auraFor).toEqual(['tk_b', 'tk_a']);
    expect(hovered.tokens.tk_b.dimmed).toBe(false);
    expect(hovered.ghostedTokenIds).toEqual([]);
  });

  it('cinematic+focus: аура вместо cutaway, авто-логика выключена, ghost нет', () => {
    const tokens = [
      token({ id: 'tk_a', x: 5, y: 4 }),
      token({ id: 'tk_b', x: 5, y: 4.5 }),
    ];
    const focus = dioramaOcclusion(tokens, [WALL_RECT], {
      focusTokenIds: ['tk_a'],
      mode: 'cinematic',
    });
    expect(focus.tokens.tk_a.focused).toBe(true);
    expect(focus.tokens.tk_a.ghost).toBe(false);
    expect(focus.tokens.tk_b.ghost).toBe(false);
    expect(focus.tokens.tk_b.dimmed).toBe(true);
    expect(focus.ghostedTokenIds).toEqual([]);
    expect(focus.dimmedTokenIds).toEqual(['tk_b']);
    expect(focus.auraFocusIds).toEqual(['tk_a']);
    // В cinematic авто-среза нет: стены остаются целыми и получают ауру.
    for (const id of ['sp_wall:s0', 'sp_wall:s2']) {
      expect(focus.walls[id]).toEqual({
        cutaway: null,
        aura: true,
        auraFor: ['tk_a'],
        opacity: 1,
      });
    }
    expect(focus.walls['sp_wall:s3']).toEqual({
      cutaway: null,
      aura: false,
      auraFor: [],
      opacity: 1,
    });
  });

  it('несколько focused: аура на каждого, стена между ними — только для заднего', () => {
    const stripe = (x: number) => ({ x, y: 0, width: 100, height: 100 });
    const twoFaceWall = (
      id: string,
      depth: number,
    ): DioramaOcclusionObject => ({
      kind: 'wall',
      id,
      depth,
      opacity: 1,
      faces: [stripe(0), stripe(200)].map((rect) => ({
        kind: 'top',
        points: rectToPolygon(rect),
      })),
    });
    const objects: DioramaOcclusionObject[] = [
      syntheticWall('w_before', 5, { x: 0, y: 0, width: 300, height: 100 }),
      syntheticToken('f1', 10, { x: 0, y: 0, width: 100, height: 100 }),
      twoFaceWall('w_between', 12),
      syntheticToken('f2', 14, { x: 200, y: 0, width: 100, height: 100 }),
      twoFaceWall('w_after', 20),
    ];
    const occ = computeDioramaOcclusion(objects, {
      focusTokenIds: ['f1', 'f2'],
      mode: 'tactical',
    });
    expect(occ.focusedTokenIds).toEqual(['f1', 'f2']);
    expect(occ.auraWallIds).toEqual(['w_between', 'w_after']);
    expect(occ.auraFocusIds).toEqual(['f1', 'f2']);
    expect(occ.ghostedTokenIds).toEqual([]);
    expect(occ.walls.w_before).toEqual({
      cutaway: null,
      aura: false,
      auraFor: [],
      opacity: 1,
    });
    expect(occ.walls.w_between).toEqual({
      cutaway: null,
      aura: true,
      auraFor: ['f1'],
      opacity: 1,
    });
    expect(occ.walls.w_after).toEqual({
      cutaway: null,
      aura: true,
      auraFor: ['f1', 'f2'],
      opacity: 1,
    });
  });

  it('аура не зависит от порога покрытия: стена 0.05 карточки тоже получает ауру', () => {
    const wall = syntheticWall('w_small', 20, {
      x: 0,
      y: 0,
      width: 5,
      height: 100,
    });
    const tokenBehind = syntheticToken('t', 10);
    const focused = computeDioramaOcclusion([tokenBehind, wall], {
      focusTokenIds: ['t'],
      mode: 'cinematic',
    });
    expect(focused.tokens.t.focused).toBe(true);
    expect(focused.tokens.t.ghost).toBe(false);
    expect(focused.tokens.t.wallCoverage).toBeCloseTo(0.05, 6);
    expect(focused.walls.w_small).toEqual({
      cutaway: null,
      aura: true,
      auraFor: ['t'],
      opacity: 1,
    });
    expect(focused.auraWallIds).toEqual(['w_small']);
    expect(focused.auraFocusIds).toEqual(['t']);
  });
});

describe('фикстура «Twilight wharf»: ТВ-фокус на ходе', () => {
  const parsed = parseSceneValue(OCCLUSION_RECORD, new Set(), true);
  const objects = dioramaObjects(toRenderModelFromRecord(parsed));

  it('tactical: стена-экран — аура, ghost только у стопки, авто-cutaway нет', () => {
    const occ = computeDioramaOcclusion(objects, {
      focusTokenIds: [EXP.turnTokenId],
      mode: 'tactical',
    });
    expect(occ.focusedTokenIds).toEqual([TK.behindWall]);
    expect(occ.auraFocusIds).toEqual(EXP.auraFocusTokenIds);
    expect(occ.tokens[TK.behindWall].focused).toBe(true);
    expect(occ.tokens[TK.behindWall].ghost).toBe(false);
    expect(occ.ghostedTokenIds).toEqual(EXP.dioramaGhostTokenIds);
    expect(occ.ghostedTokenIds).toEqual([TK.overlapBack]);
    expect(occ.tokens[TK.overlapBack].reason).toBe('token');

    // Авто-срезов нет: единственная стена-экран закрывает focused-токен и
    // потому получает ауру, а не cutaway. Все аура-стены остаются с исходной
    // opacity (0.95) и без data-cutaway.
    const cutawayIds = Object.entries(occ.walls)
      .filter(([, wall]) => wall.cutaway !== null)
      .map(([id]) => id);
    expect(cutawayIds).toEqual(EXP.cutawayWallIds);
    expect(occ.auraWallIds).toContain(`${ID.wallScreen}:s0`);
    expect(occ.auraWallIds).toContain(`${ID.wallScreen}:s2`);
    expect(occ.auraWallIds).not.toContain(`${ID.wallScreen}:s3`);
    for (const id of occ.auraWallIds) {
      expect(occ.walls[id].cutaway, `cutaway ${id}`).toBeNull();
      expect(occ.walls[id].opacity, `opacity ${id}`).toBeCloseTo(0.95, 6);
    }
    expect(occ.walls[`${ID.wallScreen}:s0`]).toMatchObject({
      cutaway: null,
      aura: true,
      auraFor: [TK.behindWall],
    });
    expect(occ.walls[`${ID.wallScreen}:s3`]).toMatchObject({
      cutaway: null,
      aura: false,
      auraFor: [],
    });

    // Без фокуса поведение авто-режима прежнее: стена срезана, оба токена —
    // призраки; ауры нет.
    const auto = computeDioramaOcclusion(objects, { mode: 'tactical' });
    expect(auto.focusedTokenIds).toEqual([]);
    expect(auto.auraWallIds).toEqual([]);
    expect(auto.auraFocusIds).toEqual([]);
    expect(auto.ghostedTokenIds).toEqual([TK.behindWall, TK.overlapBack]);
    expect(auto.walls[`${ID.wallScreen}:s0`]).toMatchObject({
      cutaway: 'auto',
      aura: false,
      opacity: 0.285,
    });

    // Cinematic без фокуса: стена цельная, призраков и ауры нет.
    const cinematic = computeDioramaOcclusion(objects, { mode: 'cinematic' });
    expect(cinematic.ghostedTokenIds).toEqual([]);
    expect(cinematic.auraWallIds).toEqual([]);
    expect(cinematic.walls[`${ID.wallScreen}:s0`]).toMatchObject({
      cutaway: null,
      aura: false,
      opacity: 0.95,
    });
  });
});
