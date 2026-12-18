import { describe, expect, it } from 'vitest';

import {
  estimateLabelWidth,
  fitFrameAspect,
  fitFrameKey,
  fitViewBox,
  flatContentBounds,
  skewContentBounds,
  toRenderModelFromRecord,
  unionFitBounds,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: FIT VIEW ENGINE ─────────────────────────────────────────────
 * Авто-кадр по занятому месту: content-bounds плоской карты и скоса, расчёт
 * кадра (маржа 1 клетка = 40 px + safety pad 6 px, минимум 6×6 клеток, 4:3),
 * округление и fallback. Примеры §4.1 по фикстурам — в
 * `fit-view-examples.test.ts`.
 */

const CELL = 40;
const TV_ASPECT = 4 / 3;
const EDGE_PAD = CELL * 0.08;
const TOKEN_FONT = CELL * 0.26;
const TOKEN_HALO = CELL * 0.03;
const TOKEN_BASE_RADIUS = 0.4 * CELL;
const VISIBLE_RING = 0.19 * CELL;
const HIDDEN_RING = 0.32 * CELL;

function model(
  overrides: {
    cols?: number;
    rows?: number;
    primitives?: ScenePrimitive[];
    tokens?: SceneToken[];
  } = {},
): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({
      grid: {
        cols: overrides.cols ?? 24,
        rows: overrides.rows ?? 24,
        unit: 'ft',
        size: 5,
      },
      primitives: overrides.primitives ?? [],
      tokens: overrides.tokens ?? [],
    }),
  );
}

function token(overrides: Partial<SceneToken> = {}): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label: 'Mira Voss',
    x: 10,
    y: 10,
    size: 1,
    visible: true,
    showHp: true,
    ...overrides,
  };
}

function parseViewBox(viewBox: string): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const [x, y, w, h] = viewBox.split(' ').map(Number);
  return { x, y, w, h };
}

const sparse = model({
  primitives: [
    {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 9,
      y: 9,
      w: 6,
      h: 6,
    },
  ],
  tokens: [token({ x: 11, y: 11 })],
});

describe('fitViewBox: маржа, минимум, аспект и округление', () => {
  it('маржа 1 клетка + safety pad 6 px с каждой стороны', () => {
    // Контент 240×240: 240 + 2·(40 + 6) = 332; начало 360 − 46 = 314.
    expect(
      fitViewBox({
        bounds: { minX: 360, minY: 360, maxX: 600, maxY: 600 },
      }),
    ).toBe('314 314 332 332');
  });

  it('fitAspect 4:3 расширяет меньшую сторону от центра контента', () => {
    const viewBox = fitViewBox({
      bounds: { minX: 360, minY: 360, maxX: 600, maxY: 600 },
      fitAspect: TV_ASPECT,
    });
    expect(viewBox).toBe('258.67 314 442.67 332');
    const frame = parseViewBox(viewBox!);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    // Поля не меньше маржи: 360 − 258.67 ≈ 101.33 ≥ 46.
    expect(360 - frame.x).toBeGreaterThanOrEqual(46);
    expect(frame.x + frame.w - 600).toBeGreaterThanOrEqual(46);
    expect(360 - frame.y).toBeCloseTo(46, 2);
  });

  it('минимальный кадр 6×6 клеток (240 px), контент центрирован', () => {
    // Контент 1×1 клетка в (5,5): 40 + 92 = 132 < 240 → кадр 240×240.
    expect(
      fitViewBox({ bounds: { minX: 200, minY: 200, maxX: 240, maxY: 240 } }),
    ).toBe('100 100 240 240');
  });

  it('высокий контент 6×10 вписывается в 4:3 всегда (поля по бокам — ок)', () => {
    const bounds = { minX: 240, minY: 240, maxX: 480, maxY: 640 };
    expect(fitViewBox({ bounds })).toBe('194 194 332 492');
    const viewBox = fitViewBox({ bounds, fitAspect: TV_ASPECT })!;
    expect(viewBox).toBe('32 194 656 492');
    const frame = parseViewBox(viewBox);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    // Вертикальная маржа ровно 46 px, по бокам — фон (≈5,2 клетки).
    expect(240 - frame.y).toBeCloseTo(46, 2);
    expect(frame.y + frame.h - 640).toBeCloseTo(46, 2);
    expect(frame.x).toBeLessThan(240);
  });

  it('широкий контент 10×6 в 4:3 получает поля сверху/снизу', () => {
    const bounds = { minX: 240, minY: 240, maxX: 640, maxY: 480 };
    const frame = parseViewBox(fitViewBox({ bounds, fitAspect: TV_ASPECT })!);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
    expect(240 - frame.x).toBeCloseTo(46, 2);
    expect(240 - frame.y).toBeGreaterThan(46);
    expect(frame.y + frame.h - 480).toBeGreaterThan(46);
  });

  it('marginPx/minSpanPx переопределяются; safety pad остаётся', () => {
    expect(
      fitViewBox({
        bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
        marginPx: 0,
        minSpanPx: 0,
      }),
    ).toBe('-6 -6 112 112');
  });

  it('пустой/невалидный контент → null; невалидный fitAspect игнорируется', () => {
    expect(fitViewBox({ bounds: null })).toBeNull();
    expect(
      fitViewBox({
        bounds: { minX: NaN, minY: 0, maxX: 10, maxY: 10 },
      }),
    ).toBeNull();
    const clean = fitViewBox({
      bounds: { minX: 360, minY: 360, maxX: 600, maxY: 600 },
      fitAspect: 0,
    });
    expect(clean).toBe('314 314 332 332');
    expect(
      fitViewBox({
        bounds: { minX: 360, minY: 360, maxX: 600, maxY: 600 },
        fitAspect: Number.NaN,
      }),
    ).toBe(clean);
  });
});

describe('flatContentBounds: статика, токены, подписи и обводка', () => {
  it('sparse 24×24: контент 6×6, токен внутри не расширяет статику', () => {
    const bounds = flatContentBounds(sparse);
    expect(bounds.static).toEqual({
      minX: 360,
      minY: 360,
      maxX: 600,
      maxY: 600,
    });
    // Токен внутри статики: динамика не выходит за её пределы.
    expect(bounds.dynamic).not.toBeNull();
    expect(bounds.dynamic!.minX).toBeGreaterThan(360);
    expect(bounds.dynamic!.maxY).toBeLessThan(600);
    expect(unionFitBounds(bounds.static, bounds.dynamic)).toEqual(
      bounds.static,
    );
  });

  it('пустая сцена → оба null; только токены → статика null', () => {
    expect(flatContentBounds(model())).toEqual({ static: null, dynamic: null });
    const tokensOnly = flatContentBounds(model({ tokens: [token()] }));
    expect(tokensOnly.static).toBeNull();
    expect(tokensOnly.dynamic).not.toBeNull();
  });

  it('подпись зоны расширяет статику по оценённой ширине текста', () => {
    const text = 'Очень длинная подпись зоны у левого края';
    const bounds = flatContentBounds(
      model({
        primitives: [
          {
            id: 'sp_zone',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 2,
            y: 2,
            w: 2,
            h: 2,
            label: text,
          },
        ],
      }),
    ).static!;
    const width = estimateLabelWidth(text, CELL * 0.24);
    const center = 3 * CELL;
    expect(bounds.minX).toBeCloseTo(center - width / 2 - EDGE_PAD, 2);
    expect(bounds.maxX).toBeCloseTo(center + width / 2 + EDGE_PAD, 2);
  });

  it('текстовая метка входит в статику вместе с мировым AABB', () => {
    const text = 'WWWWWWWWWWWWWW';
    const bounds = flatContentBounds(
      model({
        primitives: [
          { id: 'sp_label', kind: 'label', x: 12, y: 12, text, opacity: 1 },
        ],
      }),
    ).static!;
    const width = estimateLabelWidth(text, CELL * 0.3, CELL * 0.04);
    expect(bounds.minX).toBeLessThanOrEqual(12 * CELL - width / 2);
    expect(bounds.maxX).toBeGreaterThanOrEqual(12 * CELL + width / 2);
    expect(bounds.minY).toBeLessThanOrEqual(12 * CELL - CELL * 0.3);
  });

  it('у polyline с width=2 учитывается половина обводки (80/2 − 6 = 34 px)', () => {
    const wide = flatContentBounds(
      model({
        primitives: [
          {
            id: 'sp_wall',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            width: 2,
            points: [
              { x: 5, y: 5 },
              { x: 6, y: 5 },
            ],
          },
        ],
      }),
    ).static!;
    // Геометрия 200..240 по X и 200 по Y; половина обводки 40, safety pad 6.
    expect(wide.minX).toBeCloseTo(200 - 34, 2);
    expect(wide.maxX).toBeCloseTo(240 + 34, 2);
    expect(wide.minY).toBeCloseTo(200 - 34, 2);
    expect(wide.maxY).toBeCloseTo(200 + 34, 2);
  });

  it('дефолтная обводка 0.24 клетки целиком покрыта safety pad', () => {
    const thin = flatContentBounds(
      model({
        primitives: [
          {
            id: 'sp_wall',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 5, y: 5 },
              { x: 6, y: 5 },
            ],
          },
        ],
      }),
    ).static!;
    expect(thin.minX).toBe(200);
    expect(thin.maxX).toBe(240);
    expect(thin.minY).toBe(200);
    expect(thin.maxY).toBe(200);
  });

  it('токен входит квадратом, кольцом и подписью; скрытый — шире кольцом', () => {
    const visible = flatContentBounds(
      model({ tokens: [token({ label: 'A', x: 10, y: 10 })] }),
    ).dynamic!;
    const hidden = flatContentBounds(
      model({ tokens: [token({ label: 'A', x: 10, y: 10, visible: false })] }),
    ).dynamic!;
    const cx = (10 + 0.5) * CELL;
    const labelHalf =
      estimateLabelWidth('A', TOKEN_FONT) / 2 + EDGE_PAD + TOKEN_HALO;
    // Квадрат клетки 400..440; кольцо HP 420 ± 23.6 = 396.4..443.6.
    const visibleOuter = TOKEN_BASE_RADIUS + VISIBLE_RING;
    const hiddenOuter = TOKEN_BASE_RADIUS + HIDDEN_RING;
    expect(visible.minX).toBeCloseTo(cx - visibleOuter, 2);
    expect(visible.maxX).toBeCloseTo(cx + visibleOuter, 2);
    // Подпись под кружком: ниже базы на 0.3 клетки.
    const below = cx + TOKEN_BASE_RADIUS + CELL * 0.3;
    expect(visible.maxY).toBeCloseTo(
      below + TOKEN_FONT * 0.3 + EDGE_PAD + TOKEN_HALO,
      2,
    );
    expect(visible.maxX).toBeGreaterThanOrEqual(cx + labelHalf);
    // Скрытый токен (GM-превью) получает пунктирное кольцо снаружи HP.
    expect(hidden.minX).toBeCloseTo(cx - hiddenOuter, 2);
    expect(hidden.maxX).toBeCloseTo(cx + hiddenOuter, 2);
    expect(hidden.minX).toBeLessThan(visible.minX);
  });
});

describe('skewContentBounds: проекция плоских bounds матрицей 30°', () => {
  it('квадрат 6×6 клеток проецируется в 415,69×240 px', () => {
    const flat = flatContentBounds(sparse).static!;
    const skew = skewContentBounds(sparse).static!;
    // Проекция углов flat-AABB: (x−y)·cos30, (x+y)·sin30.
    const cos = Math.cos(Math.PI / 6);
    const corners = [
      [flat.minX, flat.minY],
      [flat.maxX, flat.minY],
      [flat.maxX, flat.maxY],
      [flat.minX, flat.maxY],
    ].map(([x, y]) => ({ x: (x - y) * cos, y: (x + y) * 0.5 }));
    expect(skew.minX).toBeCloseTo(Math.min(...corners.map((p) => p.x)), 6);
    expect(skew.maxX).toBeCloseTo(Math.max(...corners.map((p) => p.x)), 6);
    expect(skew.minY).toBeCloseTo(Math.min(...corners.map((p) => p.y)), 6);
    expect(skew.maxY).toBeCloseTo(Math.max(...corners.map((p) => p.y)), 6);
    expect(skew.maxX - skew.minX).toBeCloseTo(415.69, 1);
    expect(skew.maxY - skew.minY).toBeCloseTo(240, 1);
  });
});

describe('fitFrameKey и fitFrameAspect', () => {
  it('ключ сброса — id сцены + подпись статики, а не rev', () => {
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(fitFrameKey('sc_1', bounds)).toBe('sc_1|static:0,0,100,100');
    expect(fitFrameKey('sc_1', { ...bounds })).toBe(
      fitFrameKey('sc_1', bounds),
    );
    expect(fitFrameKey('sc_2', bounds)).not.toBe(fitFrameKey('sc_1', bounds));
    expect(fitFrameKey('sc_1', { ...bounds, maxX: 140 })).not.toBe(
      fitFrameKey('sc_1', bounds),
    );
    expect(fitFrameKey('sc_1', null)).toBe('sc_1|static:none');
  });

  it('аспект кадра считается по тому же кадру, что и viewBox', () => {
    expect(fitFrameAspect({ bounds: null })).toBeNull();
    const tall = { minX: 240, minY: 240, maxX: 480, maxY: 640 };
    expect(fitFrameAspect({ bounds: tall })).toBeCloseTo(332 / 492, 6);
    expect(fitFrameAspect({ bounds: tall, fitAspect: TV_ASPECT })).toBeCloseTo(
      TV_ASPECT,
      6,
    );
  });

  it('unionFitBounds игнорирует null и сохраняет ссылку, если всё внутри', () => {
    const base = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    const inside = { minX: 10, minY: 10, maxX: 20, maxY: 20 };
    expect(unionFitBounds(null, undefined)).toBeNull();
    expect(unionFitBounds(base, null, inside)).toBe(base);
    expect(unionFitBounds(base, { ...inside, maxX: 200 })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 200,
      maxY: 100,
    });
  });
});
