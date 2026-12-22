import { expect, type Page } from '@playwright/test';

import {
  HP_TONE_COLORS,
  ringSeparationIssues,
  TOKEN_RING_GEOMETRY,
  type HpTone,
  type TokenRingCheck,
} from '../support/scene-token-rings';

/**
 * ─── LANDMARK: TOKEN RING SEPARATION (UI-15) ──────────────────────────────
 * У активного токена кольцо хода и HP-кольцо не пересекаются и различимы:
 * ход лежит внутри базы (у обода), HP — снаружи базы; между полосами есть
 * зазор, HP-дуга окрашена в тон low/mid/high, ход — в `turnRing`. HP-кольцо
 * при этом не двигали: его полоса совпадает с эталоном (регрессия).
 *
 * Геометрия читается из DOM в единицах viewBox: у flat это окружности (`r`),
 * у диорамы — эллипсы (`rx`/`ry`); толщина обводки у обоих в единицах viewBox.
 */
export async function expectTurnRingSeparated(
  page: Page,
  options: { view: 'diorama' | 'flat' | 'skew'; tokenId: string; tone: HpTone },
): Promise<void> {
  const scope =
    options.view === 'diorama'
      ? page.getByTestId('diorama-svg')
      : page.getByTestId('display-scene');
  const token = scope.locator(`[data-token-id="${options.tokenId}"]`);
  await expect(token, `токен ${options.tokenId}`).toBeVisible();
  const measured = await token.evaluate((group) => {
    const read = (suffix: string) => {
      const element = group.querySelector(`[data-testid$="${suffix}"]`);
      if (!element) return null;
      const value = (name: string) => element.getAttribute(name);
      return {
        radiusX: Number(value('rx') ?? value('r')),
        radiusY: Number(value('ry') ?? value('r')),
        strokeWidth: Number(value('stroke-width')),
        stroke: value('stroke'),
      };
    };
    return {
      base: read('-base'),
      hpTrack: read('-hp-track'),
      hpArc: read('-hp-arc'),
      turn: read('-turn-ring'),
    };
  });
  expect(measured.base, 'база токена').not.toBeNull();
  expect(measured.hpTrack, 'HP-кольцо').not.toBeNull();
  expect(measured.hpArc, 'HP-дуга').not.toBeNull();
  expect(measured.turn, 'кольцо хода').not.toBeNull();
  const rings: TokenRingCheck = {
    base: measured.base!,
    hp: { ...measured.hpTrack!, stroke: measured.hpArc!.stroke },
    turn: { ...measured.turn!, stroke: measured.turn!.stroke },
  };
  const expected =
    TOKEN_RING_GEOMETRY[options.view === 'diorama' ? 'diorama' : 'flat'];
  expect(rings.base.radiusX, 'база: rx').toBeCloseTo(expected.base.radiusX, 1);
  expect(rings.hp.radiusX, 'HP-кольцо не двигали: rx').toBeCloseTo(
    expected.hp.radiusX,
    1,
  );
  expect(rings.hp.radiusY, 'HP-кольцо не двигали: ry').toBeCloseTo(
    expected.hp.radiusY,
    1,
  );
  expect(rings.hp.strokeWidth, 'HP-кольцо не двигали: толщина').toBeCloseTo(
    expected.hp.strokeWidth,
    1,
  );
  expect(rings.turn.radiusX, 'ход: rx').toBeCloseTo(expected.turn.radiusX, 1);
  expect(rings.turn.radiusY, 'ход: ry').toBeCloseTo(expected.turn.radiusY, 1);
  expect(rings.turn.strokeWidth, 'ход: толщина').toBeCloseTo(
    expected.turn.strokeWidth,
    1,
  );
  expect(rings.hp.stroke, `HP-дуга: тон ${options.tone}`).toBe(
    HP_TONE_COLORS[options.tone],
  );
  expect(
    ringSeparationIssues(
      rings,
      options.view === 'diorama'
        ? { gapX: 2, gapY: 0.5 }
        : { gapX: 3, gapY: 3 },
    ),
    'UI-15: ход внутри базы, HP снаружи, зазор и разные цвета',
  ).toEqual([]);
}
