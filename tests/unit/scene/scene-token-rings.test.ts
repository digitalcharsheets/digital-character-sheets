import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import { TokenGhost } from '@/components/scene/scene-token-layer';
import {
  toRenderModelFromRecord,
  type SceneInitiative,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  HP_TONE_COLORS,
  ringInnerX,
  ringInnerY,
  ringOuterX,
  ringOuterY,
  ringSeparationIssues,
  TOKEN_RING_GEOMETRY,
  TURN_RING_COLOR,
  type RingBand,
  type TokenRingCheck,
} from '@tests/support/scene-token-rings';

/**
 * ─── LANDMARK: TOKEN TURN/HP RINGS (UI-15) ────────────────────────────────
 * Раньше кольцо хода пересекало HP-кольцо (flat — 32 % толщины, диорама —
 * 42 %), а при HP mid жёлтый `turnRing` и янтарный `hpMid` сливались в одно
 * кольцо. Теперь ход лежит внутри базы (у обода), HP — снаружи базы: полосы
 * не пересекаются, между ними зазор, цвета разные при любом тоне HP.
 *
 * Здесь проверяются реальная разметка обоих рендереров (полосы, цвета для
 * low/mid/high, призрак и скрытый токен) и эталонные радиусы: HP-кольцо не
 * двигали, поэтому его полоса прежняя, а поменялся только turn.
 */

function token(overrides: Partial<SceneToken> & { id: string }): SceneToken {
  return {
    kind: 'enemy',
    label: overrides.id,
    x: 2,
    y: 2,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 10, max: 12 },
    ...overrides,
  };
}

/** Три токена: HP low (3/12), mid (7/12) и high (11/12); ход — у среднего. */
const TOKENS: SceneToken[] = [
  token({
    id: 'tk_low',
    label: 'Ash scout',
    x: 2,
    y: 2,
    manualVitals: { current: 3, max: 12 },
  }),
  token({
    id: 'tk_mid',
    label: 'Ash raider',
    x: 6,
    y: 2,
    manualVitals: { current: 7, max: 12 },
  }),
  token({
    id: 'tk_high',
    label: 'Ash captain',
    x: 10,
    y: 2,
    manualVitals: { current: 11, max: 12 },
  }),
];

const INITIATIVE: SceneInitiative = {
  enabled: true,
  round: 1,
  turnTokenId: 'tk_mid',
  entries: TOKENS.map((item, index) => ({
    tokenId: item.id,
    value: 10 - index,
  })),
};

function model(tokens: SceneToken[] = TOKENS) {
  return toRenderModelFromRecord(
    makeTestScene({
      grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
      tokens,
      initiative: INITIATIVE,
    }),
  );
}

function renderFlat(tokens: SceneToken[] = TOKENS): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, { scene: model(tokens), turnTokenId: 'tk_mid' }),
  );
}

function renderDiorama(tokens: SceneToken[] = TOKENS): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: model(tokens), turnTokenId: 'tk_mid' }),
  );
}

/** Фрагмент разметки одного токена: от его `data-token-id` до следующего. */
function tokenBlock(markup: string, tokenId: string): string {
  const start = markup.indexOf(`data-token-id="${tokenId}"`);
  if (start < 0) throw new Error(`нет токена ${tokenId}`);
  const next = markup.indexOf('data-token-id="', start + 15);
  return markup.slice(start, next < 0 ? undefined : next);
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(tag);
  return match ? match[1] : null;
}

function element(block: string, testId: string): string {
  const match = new RegExp(
    `<(?:circle|ellipse|path)\\b[^>]*data-testid="${testId}"[^>]*>`,
    'u',
  ).exec(block);
  if (!match) throw new Error(`нет элемента ${testId}`);
  return match[0];
}

function band(tag: string): RingBand {
  const radiusX = Number(attr(tag, 'rx') ?? attr(tag, 'r'));
  const radiusY = Number(attr(tag, 'ry') ?? attr(tag, 'r'));
  const strokeWidth = Number(attr(tag, 'stroke-width'));
  return { radiusX, radiusY, strokeWidth };
}

/** Кольца токена: turn есть только у активного, поэтому он опционален. */
interface ParsedRings {
  base: RingBand;
  hp: TokenRingCheck['hp'];
  turn: TokenRingCheck['turn'] | null;
}

function turnOf(block: string, testId: string): TokenRingCheck['turn'] | null {
  const match = new RegExp(
    `<(?:circle|ellipse)\\b[^>]*data-testid="${testId}"[^>]*>`,
    'u',
  ).exec(block);
  if (!match) return null;
  return { ...band(match[0]), stroke: attr(match[0], 'stroke') };
}

function flatRings(markup: string, tokenId: string): ParsedRings {
  const block = tokenBlock(markup, tokenId);
  const hpTrack = element(block, 'token-hp-track');
  const hpArc = element(block, 'token-hp-arc');
  return {
    base: band(element(block, 'token-base')),
    hp: { ...band(hpTrack), stroke: attr(hpArc, 'stroke') },
    turn: turnOf(block, 'token-turn-ring'),
  };
}

function dioramaRings(markup: string, tokenId: string): ParsedRings {
  const block = tokenBlock(markup, tokenId);
  const hpTrack = element(block, 'diorama-token-hp-track');
  const hpArc = element(block, 'diorama-token-hp-arc');
  return {
    base: band(element(block, 'diorama-token-base')),
    hp: { ...band(hpTrack), stroke: attr(hpArc, 'stroke') },
    turn: turnOf(block, 'diorama-token-turn-ring'),
  };
}

type ExpectedGeometry = (typeof TOKEN_RING_GEOMETRY)['flat' | 'diorama'];

function expectBands(name: string, actual: RingBand, target: RingBand): void {
  expect(actual.radiusX, `${name}.rx`).toBeCloseTo(target.radiusX, 1);
  expect(actual.radiusY, `${name}.ry`).toBeCloseTo(target.radiusY, 1);
  expect(actual.strokeWidth, `${name}.stroke`).toBeCloseTo(
    target.strokeWidth,
    1,
  );
}

/** База и HP-кольцо: эталонные полосы (HP не двигали). */
function expectHpRing(rings: ParsedRings, expected: ExpectedGeometry): void {
  expectBands('base', rings.base, expected.base);
  expectBands('hp', rings.hp, expected.hp);
}

/** Полная проверка активного токена: полосы + разделимость колец. */
function expectTurnHpRing(
  rings: ParsedRings,
  expected: ExpectedGeometry,
  minimum: { gapX: number; gapY: number },
): TokenRingCheck {
  expectHpRing(rings, expected);
  expect(rings.turn, 'кольцо хода у активного токена').not.toBeNull();
  expectBands('turn', rings.turn!, expected.turn);
  const full: TokenRingCheck = { ...rings, turn: rings.turn! };
  expect(ringSeparationIssues(full, minimum)).toEqual([]);
  return full;
}

function ghostRingsFromMarkup(
  markup: string,
  marker: string,
  prefix: string,
): TokenRingCheck {
  const start = markup.indexOf(`data-testid="${marker}"`);
  if (start < 0) throw new Error(`нет призрака ${marker}`);
  const block = markup.slice(start);
  const hpTrack = element(block, `${prefix}-hp-track`);
  const hpArc = element(block, `${prefix}-hp-arc`);
  const turn = element(block, `${prefix}-turn-ring`);
  return {
    base: band(element(block, `${prefix}-base`)),
    hp: { ...band(hpTrack), stroke: attr(hpArc, 'stroke') },
    turn: { ...band(turn), stroke: attr(turn, 'stroke') },
  };
}

describe('UI-15: кольцо хода внутри базы, HP снаружи (flat)', () => {
  const markup = renderFlat();
  const EXPECTED = TOKEN_RING_GEOMETRY.flat;

  it('HP-кольцо не двигали: полоса прежняя (r 20.8, толщина 5.6)', () => {
    for (const id of ['tk_low', 'tk_mid', 'tk_high']) {
      expectHpRing(flatRings(markup, id), EXPECTED);
    }
  });

  it('ход и HP активного токена не пересекаются: зазор 4 по обеим осям, ход внутри базы', () => {
    const rings = expectTurnHpRing(flatRings(markup, 'tk_mid'), EXPECTED, {
      gapX: 3,
      gapY: 3,
    });
    // Явные числа: turn [11.6; 14], база r = 16, HP [18; 23.6].
    expect(ringOuterX(rings.turn)).toBeLessThanOrEqual(16);
    expect(ringInnerX(rings.hp) - ringOuterX(rings.turn)).toBeCloseTo(4, 1);
    expect(ringOuterY(rings.turn)).toBeLessThanOrEqual(16);
    expect(ringInnerY(rings.hp) - ringOuterY(rings.turn)).toBeCloseTo(4, 1);
  });

  it('цвета: ход — turnRing, HP-дуга — тон low/mid/high, они различны', () => {
    expect(flatRings(markup, 'tk_low').hp.stroke).toBe(HP_TONE_COLORS.low);
    expect(flatRings(markup, 'tk_mid').hp.stroke).toBe(HP_TONE_COLORS.mid);
    expect(flatRings(markup, 'tk_high').hp.stroke).toBe(HP_TONE_COLORS.high);
    expect(flatRings(markup, 'tk_mid').turn?.stroke).toBe(TURN_RING_COLOR);
    // Именно mid-пара (жёлтый #f2c94c / янтарный #c08b2e) раньше сливалась.
    expect(HP_TONE_COLORS.mid).not.toBe(TURN_RING_COLOR);
  });

  it('ход только у активного токена; у остальных кольца нет', () => {
    expect(tokenBlock(markup, 'tk_mid')).toContain(
      'data-testid="token-turn-ring"',
    );
    expect(tokenBlock(markup, 'tk_low')).not.toContain(
      'data-testid="token-turn-ring"',
    );
    expect(tokenBlock(markup, 'tk_high')).not.toContain(
      'data-testid="token-turn-ring"',
    );
  });

  it('скрытый активный токен: ход внутри базы, маркер скрытости снаружи — без пересечения', () => {
    const hidden = token({
      id: 'tk_mid',
      label: 'Hidden scout',
      visible: false,
      manualVitals: { current: 7, max: 12 },
    });
    const rings = expectTurnHpRing(
      flatRings(renderFlat([hidden]), 'tk_mid'),
      EXPECTED,
      {
        gapX: 3,
        gapY: 3,
      },
    );
    // Кольцо скрытости: r = 16 + 0.26·40 = 26.4, толщина 4.8 → [24.0; 28.8];
    // ход внутри базы (outer ≤ 16) и до маркера не достаёт.
    expect(ringOuterX(rings.turn)).toBeLessThan(24);
    expect(ringInnerY(rings.hp)).toBeGreaterThan(ringOuterY(rings.turn));
  });

  it('призрак активного токена повторяет ту же геометрию колец', () => {
    const tokenModel = model([TOKENS[1]]).tokens[0];
    const ghost = renderToStaticMarkup(
      createElement(TokenGhost, { token: tokenModel, active: true }),
    );
    const rings = ghostRingsFromMarkup(ghost, 'token-ghost', 'token-ghost');
    expectTurnHpRing(rings, EXPECTED, { gapX: 3, gapY: 3 });
    // У призрака дуга HP рисуется тем же кругом с dasharray; цвет — тон mid.
    expect(rings.hp.stroke).toBe(HP_TONE_COLORS.mid);
  });
});

describe('UI-15: кольцо хода внутри базы, HP снаружи (диорама)', () => {
  const markup = renderDiorama();
  const EXPECTED = TOKEN_RING_GEOMETRY.diorama;

  it('HP-кольцо не двигали: полоса прежняя (rx 29.39, ry 16.97, толщина 4.8)', () => {
    for (const id of ['tk_low', 'tk_mid', 'tk_high']) {
      expectHpRing(dioramaRings(markup, id), EXPECTED);
    }
  });

  it('ход и HP активного токена не пересекаются: ход внутри базы, зазор по X ≥ 2, по Y ≥ 0.5', () => {
    const rings = expectTurnHpRing(dioramaRings(markup, 'tk_mid'), EXPECTED, {
      gapX: 2,
      gapY: 0.5,
    });
    expect(ringOuterX(rings.turn)).toBeLessThanOrEqual(rings.base.radiusX);
    expect(ringOuterY(rings.turn)).toBeLessThanOrEqual(rings.base.radiusY);
    expect(ringInnerX(rings.hp) - ringOuterX(rings.turn)).toBeCloseTo(4.2, 1);
    expect(ringInnerY(rings.hp) - ringOuterY(rings.turn)).toBeCloseTo(0.9, 1);
  });

  it('цвета: ход — turnRing, HP-дуга — тон low/mid/high', () => {
    expect(dioramaRings(markup, 'tk_low').hp.stroke).toBe(HP_TONE_COLORS.low);
    expect(dioramaRings(markup, 'tk_mid').hp.stroke).toBe(HP_TONE_COLORS.mid);
    expect(dioramaRings(markup, 'tk_high').hp.stroke).toBe(HP_TONE_COLORS.high);
    expect(dioramaRings(markup, 'tk_mid').turn?.stroke).toBe(TURN_RING_COLOR);
  });

  it('призрак перекрытого активного токена: кольца так же разведены', () => {
    const overlapping = [
      token({ id: 'tk_mid', label: 'Ash raider', x: 6, y: 2 }),
      token({ id: 'tk_back', label: 'Ash scout', x: 6.5, y: 2 }),
    ];
    const ghostMarkup = renderDiorama(overlapping);
    const rings = ghostRingsFromMarkup(
      ghostMarkup,
      'diorama-token-ghost',
      'diorama-ghost',
    );
    expectTurnHpRing(rings, EXPECTED, { gapX: 2, gapY: 0.5 });
  });
});

describe('UI-15: проверка ловит прежнюю пересекающуюся геометрию', () => {
  it('старый flat: turn r 18.4 / sw 2.8 пересекал HP [18; 23.6]', () => {
    const old: TokenRingCheck = {
      base: { radiusX: 16, radiusY: 16, strokeWidth: 1.6 },
      hp: {
        radiusX: 20.8,
        radiusY: 20.8,
        strokeWidth: 5.6,
        stroke: HP_TONE_COLORS.mid,
      },
      turn: {
        radiusX: 18.4,
        radiusY: 18.4,
        strokeWidth: 2.8,
        stroke: TURN_RING_COLOR,
      },
    };
    const issues = ringSeparationIssues(old, { gapX: 3, gapY: 3 });
    expect(issues.join(' ')).toContain('зазор ход/HP по X');
    expect(issues.join(' ')).toContain('зазор ход/HP по Y');
    expect(issues.join(' ')).toContain('ход выходит из базы');
  });

  it('старая диорама: turn r 22 (rx 26.94, ry 15.56, sw 3.2) пересекал HP', () => {
    const old: TokenRingCheck = {
      base: TOKEN_RING_GEOMETRY.diorama.base,
      hp: { ...TOKEN_RING_GEOMETRY.diorama.hp, stroke: HP_TONE_COLORS.mid },
      turn: {
        radiusX: 26.94,
        radiusY: 15.56,
        strokeWidth: 3.2,
        stroke: TURN_RING_COLOR,
      },
    };
    const issues = ringSeparationIssues(old, { gapX: 2, gapY: 0.5 });
    expect(issues.join(' ')).toContain('зазор ход/HP по X');
    expect(issues.join(' ')).toContain('ход выходит из базы');
  });

  it('один цвет у HP и хода — тоже нарушение', () => {
    const same: TokenRingCheck = {
      ...TOKEN_RING_GEOMETRY.diorama,
      hp: { ...TOKEN_RING_GEOMETRY.diorama.hp, stroke: TURN_RING_COLOR },
      turn: { ...TOKEN_RING_GEOMETRY.diorama.turn, stroke: TURN_RING_COLOR },
    };
    expect(ringSeparationIssues(same, { gapX: 2, gapY: 0.5 })).toContain(
      'HP и ход одного цвета',
    );
  });
});
