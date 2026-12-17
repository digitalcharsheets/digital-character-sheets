import { describe, expect, it } from 'vitest';

import {
  computeDioramaOcclusion,
  computeFlatOcclusion,
  dioramaObjects,
  rectToPolygon,
  toRenderModelFromRecord,
  type DioramaOcclusionObject,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE OCCLUSION MODEL ──────────────────────────────────────
 * Пороги и множества cutaway/ghost/focus/dim (D68): в перекрытие попадают
 * только стены/токены, рисующиеся ПОСЛЕ токена; focused режет стены сильнее и
 * тушит передних; cinematic выключает авто-логику. Геометрия пересечений и
 * порядок клика — в `occlusion.test.ts`.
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

function dioramaModel(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [WALL_RECT],
) {
  return toRenderModelFromRecord(makeTestScene({ tokens, primitives }));
}

function dioramaOcclusion(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [WALL_RECT],
  options: Parameters<typeof computeDioramaOcclusion>[1] = {},
) {
  return computeDioramaOcclusion(
    dioramaObjects(dioramaModel(tokens, primitives)),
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

describe('occlusion: диорама (модель)', () => {
  it('стена rect x=4..8 y=5..6 перекрывает токен (5;4): ghost reason wall + cutaway', () => {
    const occ = dioramaOcclusion([token({ id: 'tk_a', x: 5, y: 4 })]);
    const state = occ.tokens.tk_a;
    expect(state.ghost).toBe(true);
    expect(state.reason).toBe('wall');
    expect(state.wallCoverage).toBeCloseTo(0.57, 2);
    expect(state.tokenCoverage).toBe(0);
    expect(occ.ghostedTokenIds).toEqual(['tk_a']);
    expect(occ.walls['sp_wall:s0']).toEqual({ cutaway: 'auto', opacity: 0.3 });
  });

  it('cutaway умножает wall.opacity, а кинематографический режим без фокуса всё цельное', () => {
    const scene = [token({ id: 'tk_a', x: 5, y: 4 })];
    const wall = { ...WALL_RECT, opacity: 0.8 } as ScenePrimitive;
    const tactical = dioramaOcclusion(scene, [wall]);
    expect(tactical.walls['sp_wall:s0']).toEqual({
      cutaway: 'auto',
      opacity: 0.24,
    });

    const cinematic = dioramaOcclusion(scene, [wall], { mode: 'cinematic' });
    expect(cinematic.tokens.tk_a.ghost).toBe(false);
    expect(cinematic.tokens.tk_a.reason).toBeNull();
    expect(cinematic.walls['sp_wall:s0']).toEqual({
      cutaway: null,
      opacity: 0.8,
    });
    expect(cinematic.ghostedTokenIds).toEqual([]);
  });

  it('перекрытие токен-токен: задний ghost, передний цельный; (9;8)+(9.5;8) проходит порог', () => {
    const occ = dioramaOcclusion(
      [token({ id: 'tk_a', x: 9, y: 8 }), token({ id: 'tk_b', x: 9.5, y: 8 })],
      [],
    );
    expect(occ.tokens.tk_a.ghost).toBe(true);
    expect(occ.tokens.tk_a.reason).toBe('token');
    expect(occ.tokens.tk_a.tokenCoverage).toBeCloseTo(0.344, 2);
    expect(occ.tokens.tk_b.ghost).toBe(false);
    expect(occ.tokens.tk_b.reason).toBeNull();
    expect(occ.ghostedTokenIds).toEqual(['tk_a']);
  });

  it('wall+token: оба перекрытия складываются в reason wall+token', () => {
    const occ = dioramaOcclusion([
      token({ id: 'tk_a', x: 5, y: 4 }),
      token({ id: 'tk_b', x: 5, y: 4.5 }),
    ]);
    expect(occ.tokens.tk_a.reason).toBe('wall+token');
    expect(occ.tokens.tk_a.wallCoverage).toBeCloseTo(0.57, 2);
    expect(occ.tokens.tk_a.tokenCoverage).toBeCloseTo(0.344, 2);
    expect(occ.tokens.tk_b.reason).toBe('wall');
    expect(occ.ghostedTokenIds).toEqual(['tk_a', 'tk_b']);
  });

  it('focused: стена срезается сильнее (0.12), передний сосед тускнеет, ghost не нужен', () => {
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
    expect(focus.tokens.tk_b.dimmed).toBe(true);
    expect(focus.walls['sp_wall:s0']).toEqual({
      cutaway: 'focus',
      opacity: 0.12,
    });
    expect(focus.walls['sp_wall:s2']).toEqual({
      cutaway: 'auto',
      opacity: 0.3,
    });
    expect(focus.dimmedTokenIds).toEqual(['tk_b']);

    // hovered — тот же фокус; порядок «focus, затем hovered» виден в ids.
    const hovered = dioramaOcclusion(tokens, [WALL_RECT], {
      focusTokenIds: ['tk_b'],
      hoveredTokenId: 'tk_a',
      mode: 'cinematic',
    });
    expect(hovered.focusedTokenIds).toEqual(['tk_b', 'tk_a']);
    expect(hovered.tokens.tk_b.dimmed).toBe(false);
    expect(hovered.ghostedTokenIds).toEqual([]);
  });

  it('cinematic+focus: только focused-cutaway/raise/dim, авто-логика выключена', () => {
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
    expect(focus.walls['sp_wall:s0']).toEqual({
      cutaway: 'focus',
      opacity: 0.12,
    });
    // s2 перекрывает только не-focused tk_b — в cinematic не срезается.
    expect(focus.walls['sp_wall:s2']).toEqual({ cutaway: null, opacity: 1 });
  });

  it('пороги: 0.12 для авто и 0.02 для focused; стены позади токена не считаются', () => {
    // Стена 0.05 карточки: авто-порог 0.12 не пройден, focused-порог 0.02 — да.
    const wall = syntheticWall('w_small', 20, {
      x: 0,
      y: 0,
      width: 5,
      height: 100,
    });
    const tokenBehind = syntheticToken('t', 10);
    const auto = computeDioramaOcclusion([tokenBehind, wall], {
      mode: 'tactical',
    });
    expect(auto.tokens.t.wallCoverage).toBeCloseTo(0.05, 6);
    expect(auto.tokens.t.ghost).toBe(false);
    expect(auto.walls.w_small.cutaway).toBeNull();
    expect(auto.walls.w_small.opacity).toBe(1);

    const focused = computeDioramaOcclusion([tokenBehind, wall], {
      focusTokenIds: ['t'],
      mode: 'cinematic',
    });
    expect(focused.tokens.t.focused).toBe(true);
    expect(focused.walls.w_small).toEqual({ cutaway: 'focus', opacity: 0.12 });
    expect(focused.tokens.t.wallCoverage).toBeCloseTo(0.05, 6);

    // Стена 0.15 карточки — авто-ghost + cutaway 0.3.
    const big = syntheticWall(
      'w_big',
      20,
      { x: 0, y: 0, width: 15, height: 100 },
      0.5,
    );
    const autoBig = computeDioramaOcclusion([tokenBehind, big], {
      mode: 'tactical',
    });
    expect(autoBig.tokens.t.ghost).toBe(true);
    expect(autoBig.tokens.t.reason).toBe('wall');
    expect(autoBig.walls.w_big).toEqual({ cutaway: 'auto', opacity: 0.15 });

    // Стена ПОЗАДИ токена (depth меньше) не перекрывает его.
    const behind = syntheticWall('w_behind', 5, {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const noHit = computeDioramaOcclusion([behind, tokenBehind], {
      mode: 'tactical',
    });
    expect(noHit.tokens.t.wallCoverage).toBe(0);
    expect(noHit.tokens.t.ghost).toBe(false);
    expect(noHit.walls.w_behind.cutaway).toBeNull();

    // Две стены по 0.10: суммарно 0.20 → ghost, обе участвуют в cutaway.
    const first = syntheticWall('w1', 20, {
      x: 0,
      y: 0,
      width: 10,
      height: 100,
    });
    const second = syntheticWall('w2', 30, {
      x: 10,
      y: 0,
      width: 10,
      height: 100,
    });
    const split = computeDioramaOcclusion([tokenBehind, first, second], {
      mode: 'tactical',
    });
    expect(split.tokens.t.wallCoverage).toBeCloseTo(0.2, 6);
    expect(split.tokens.t.ghost).toBe(true);
    expect(split.walls.w1.cutaway).toBe('auto');
    expect(split.walls.w2.cutaway).toBe('auto');

    // Токен-токен: 0.1 перекрытия недостаточно, 0.2 — достаточно.
    const back = syntheticToken('back', 10, {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const smallFront = syntheticToken('small', 20, {
      x: 90,
      y: 0,
      width: 100,
      height: 100,
    });
    const small = computeDioramaOcclusion([back, smallFront], {
      mode: 'tactical',
    });
    expect(small.tokens.back.tokenCoverage).toBeCloseTo(0.1, 6);
    expect(small.tokens.back.ghost).toBe(false);
    const bigFront = syntheticToken('big', 20, {
      x: 80,
      y: 0,
      width: 100,
      height: 100,
    });
    const enough = computeDioramaOcclusion([back, bigFront], {
      mode: 'tactical',
    });
    expect(enough.tokens.back.tokenCoverage).toBeCloseTo(0.2, 6);
    expect(enough.tokens.back.ghost).toBe(true);
    expect(enough.tokens.back.reason).toBe('token');
  });
});

describe('occlusion: flat (модель)', () => {
  const pair = [
    token({ id: 'tk_a', x: 9, y: 8 }),
    token({ id: 'tk_b', x: 9.5, y: 8 }),
  ];

  it('tactical: задний ghost с overlap 0.5, передний цельный', () => {
    const occ = computeFlatOcclusion(pair, { mode: 'tactical' });
    expect(occ.order).toEqual(['tk_a', 'tk_b']);
    expect(occ.tokens.tk_a.overlap).toBeCloseTo(0.5, 6);
    expect(occ.tokens.tk_a.ghost).toBe(true);
    expect(occ.tokens.tk_a.overlapped).toBe(true);
    expect(occ.tokens.tk_b.ghost).toBe(false);
    expect(occ.ghostedTokenIds).toEqual(['tk_a']);
  });

  it('cinematic: ghost выключен, focused всё равно поднимается и тушит передних', () => {
    const plain = computeFlatOcclusion(pair, { mode: 'cinematic' });
    expect(plain.ghostedTokenIds).toEqual([]);
    expect(plain.tokens.tk_a.ghost).toBe(false);
    expect(plain.tokens.tk_a.overlapped).toBe(true);

    const focusBack = computeFlatOcclusion(pair, {
      mode: 'cinematic',
      selectedTokenIds: ['tk_a'],
    });
    expect(focusBack.focusedTokenIds).toEqual(['tk_a']);
    expect(focusBack.tokens.tk_a.focused).toBe(true);
    expect(focusBack.tokens.tk_a.ghost).toBe(false);
    expect(focusBack.tokens.tk_b.dimmed).toBe(true);
    expect(focusBack.raisedTokenIds).toEqual(['tk_a']);
    expect(focusBack.dimmedTokenIds).toEqual(['tk_b']);
  });

  it('tactical+focused: focused не ghost, передний тускнеет; hovered тоже фокус', () => {
    const focusBack = computeFlatOcclusion(pair, {
      mode: 'tactical',
      hoveredTokenId: 'tk_a',
    });
    expect(focusBack.focusedTokenIds).toEqual(['tk_a']);
    expect(focusBack.ghostedTokenIds).toEqual([]);
    expect(focusBack.dimmedTokenIds).toEqual(['tk_b']);

    // Фокус на переднем: задний остаётся призраком, тушить некого.
    const focusFront = computeFlatOcclusion(pair, {
      mode: 'tactical',
      selectedTokenIds: ['tk_b'],
    });
    expect(focusFront.tokens.tk_a.ghost).toBe(true);
    expect(focusFront.tokens.tk_b.ghost).toBe(false);
    expect(focusFront.dimmedTokenIds).toEqual([]);
  });

  it('скрытые токены участвуют в порядке flat; порог перекрытия 0.12', () => {
    const occ = computeFlatOcclusion(
      [
        token({ id: 'tk_back', x: 4, y: 4, visible: false }),
        token({ id: 'tk_front', x: 4.5, y: 4 }),
      ],
      { mode: 'tactical' },
    );
    expect(occ.order).toEqual(['tk_back', 'tk_front']);
    expect(occ.tokens.tk_back.ghost).toBe(true);
    expect(occ.tokens.tk_back.overlap).toBeCloseTo(0.5, 6);

    // Сдвиг на 0.5 при size 1 → 0.5; касание краем (x=5) → 0, ghost нет.
    const touch = computeFlatOcclusion(
      [token({ id: 'a', x: 4, y: 4 }), token({ id: 'b', x: 5, y: 4 })],
      { mode: 'tactical' },
    );
    expect(touch.tokens.a.overlap).toBe(0);
    expect(touch.tokens.a.ghost).toBe(false);

    // Перекрытие 0.5/9 ≈ 0.056 (< 0.12): сзади size 3, передний наезжает
    // углом; ghost не появляется.
    const slight = computeFlatOcclusion(
      [
        token({ id: 'a', x: 4, y: 4, size: 3 }),
        token({ id: 'b', x: 6, y: 6.5 }),
      ],
      { mode: 'tactical' },
    );
    expect(slight.tokens.a.overlap).toBeCloseTo(0.5 / 9, 6);
    expect(slight.tokens.a.overlap).toBeLessThan(0.12);
    expect(slight.tokens.a.ghost).toBe(false);
  });
});
