import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import {
  SCENE_CELL_PX,
  skewLabelScale,
  toRenderModelFromRecord,
} from '@/lib/scene';

import { parseRenderedLabels } from '@tests/support/scene-label-probe';
import { buildBridgeOverCanyon } from '@tests/support/visual-seed-scenes';

/**
 * ─── LANDMARK: TOKEN LABEL SIZE ───────────────────────────────────────────
 * На ТВ имя токена — не меньше 12 px в 1920-раскладке. Кегль включается
 * только на экране игроков (`tvTokenLabels`): во flat это 0.32 клетки
 * (12,8 ед. → ≈13,4 px на кадре Bridge при масштабе ~1,043); в skew кадр —
 * изометрический AABB и шире плоского, поэтому тот же кегль на экране мельче,
 * и `SceneSvg` компенсирует его по фактическим кадрам (`skewLabelScale`),
 * возвращая экранный размер flat. Редактор, превью, локации и GM-RUN
 * остаются на 0.26 клетки (10,4 ед.). Диорама (16,8 ед. × ~0,733 =
 * 12,3 px) не меняется; плотная арена 24×24 — известный предел читаемости подписей.
 *
 * Браузерную проверку тех же чисел по `getScreenCTM()` делает
 * `tests/visual/display.spec.ts`; здесь — быстрый контракт рендерера.
 */

const CELL = SCENE_CELL_PX;
/** Масштаб кадра Bridge на ТВ 1920 (замер аудита: пол 960 ед. = 1002 px). */
const BRIDGE_PX_PER_UNIT = 1.043;
/** Ширина карты на ТВ 1920: контейнер 4:3 с учётом полей, с запасом вниз. */
const TV_MAP_WIDTH_PX = 1090;
const D18_MIN_PX = 12;
const EDITOR_FONT = CELL * 0.26;
const TV_FONT = CELL * 0.32;

function bridgeModel() {
  const record = buildBridgeOverCanyon({
    id: 'sc_BRIDGE0001',
    chapterId: 'ch_BRIDGE0001',
    pc: { memberId: 'mem_BRIDGE01', characterId: 'ch_BRIDGE001' },
    npcCharacterId: 'ch_BRIDGE002',
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    rev: 1,
  });
  return toRenderModelFromRecord(record);
}

function renderView(
  model: ReturnType<typeof bridgeModel>,
  view: 'flat' | 'skew',
  tvTokenLabels: boolean,
): { markup: string; viewBox: number[]; tokenFonts: number[] } {
  const markup = renderToStaticMarkup(
    createElement(SceneSvg, {
      scene: model,
      view,
      fit: 'content',
      fitAspect: 4 / 3,
      tvTokenLabels,
    }),
  );
  const viewBox = (/<svg viewBox="([^"]+)"/u.exec(markup)?.[1] ?? '')
    .split(' ')
    .map(Number);
  const tokenFonts = parseRenderedLabels(markup)
    .filter((label) => label.kind === 'token')
    .map((label) => label.fontSize);
  return { markup, viewBox, tokenFonts };
}

describe('D18: кегль подписей токенов только на экране игроков', () => {
  it('без tvTokenLabels (редактор, превью, локации, GM-RUN) — прежние 0.26 клетки', () => {
    for (const view of ['flat', 'skew'] as const) {
      const { tokenFonts } = renderView(bridgeModel(), view, false);
      expect(tokenFonts.length).toBeGreaterThan(0);
      for (const fontSize of tokenFonts) {
        expect(fontSize).toBeCloseTo(EDITOR_FONT, 6);
      }
    }
  });

  it('ТВ flat: 0.32 клетки, при масштабе Bridge 1920 — больше 12 px', () => {
    const { tokenFonts } = renderView(bridgeModel(), 'flat', true);
    expect(tokenFonts.length).toBeGreaterThan(0);
    for (const fontSize of tokenFonts) {
      expect(fontSize).toBeCloseTo(TV_FONT, 6);
      expect(fontSize * BRIDGE_PX_PER_UNIT).toBeGreaterThanOrEqual(D18_MIN_PX);
    }
  });

  it('ТВ skew: кегль компенсирован шириной кадра и на экране не меньше flat', () => {
    const flat = renderView(bridgeModel(), 'flat', true);
    const skew = renderView(bridgeModel(), 'skew', true);
    // Кадр скоса шире плоского: тот же кегль на экране был бы мельче.
    expect(skew.viewBox[2]).toBeGreaterThan(flat.viewBox[2]);
    for (const fontSize of skew.tokenFonts) {
      expect(fontSize).toBeGreaterThan(TV_FONT);
      // Та же ширина контейнера → одинаковый экранный кегль у flat и skew.
      const flatEm = TV_FONT / flat.viewBox[2];
      const skewEm = fontSize / skew.viewBox[2];
      expect(skewEm).toBeCloseTo(flatEm, 4);
      expect(
        (fontSize * TV_MAP_WIDTH_PX) / skew.viewBox[2],
        'skew: экранный кегль при 1920',
      ).toBeGreaterThanOrEqual(D18_MIN_PX);
    }
  });
});

describe('skewLabelScale: масштаб кадров и контейнер', () => {
  const flatFrame = { width: 1052, height: 789 };
  const skewFrame = { width: 1482.84, height: 1112.13 };

  it('4:3-контейнер: отношение нормализованных кадров', () => {
    // Оба кадра 4:3, поэтому масштаб обратен ширине: 1482.84 / 1052.
    expect(skewLabelScale(flatFrame, skewFrame, 4 / 3)).toBeCloseTo(
      1482.84 / 1052,
      5,
    );
  });

  it('высокий кадр: плоский масштабируется по высоте, скос — по ширине', () => {
    // 16×24 клетки: плоский кадр 732×1052 (высокий), скос 1482×1112 (4:3).
    const tallFlat = { width: 732, height: 1052 };
    const tallSkew = { width: 1482, height: 1112 };
    const expected =
      Math.max(1482, (4 / 3) * 1112) / Math.max(732, (4 / 3) * 1052);
    expect(skewLabelScale(tallFlat, tallSkew, 4 / 3)).toBeCloseTo(expected, 6);
    expect(skewLabelScale(tallFlat, tallSkew, 4 / 3)).toBeGreaterThan(1);
  });

  it('без аспекта (экспорт): сравнение по ширине', () => {
    expect(
      skewLabelScale(
        { width: 1000, height: 500 },
        { width: 1500, height: 800 },
        undefined,
      ),
    ).toBeCloseTo(1.5, 6);
  });

  it('вырожденный кадр не ломает кегль', () => {
    expect(skewLabelScale({ width: 0, height: 0 }, skewFrame, 4 / 3)).toBe(1);
    expect(skewLabelScale(flatFrame, { width: 0, height: 0 }, 4 / 3)).toBe(1);
  });
});
