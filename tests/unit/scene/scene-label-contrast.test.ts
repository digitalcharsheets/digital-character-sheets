import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  SCENE_CELL_PX,
  SCENE_PALETTE,
  toRenderModelFromRecord,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  TEXTURE_PRIMITIVES,
  TEXTURE_SHOWCASE_RECORD,
} from '@tests/support/scene-texture';

/**
 * ─── LANDMARK: PAPER LABEL CONTRAST ───────────────────────────────────────
 * Подписи зон и меток на сцене-«бумаге»: золотая заливка без обводки даёт на
 * `paperBase` 1.65–1.95:1 (WCAG требует ≥4.5:1). Тёмная обводка
 * `tokenLabelHalo` поверх заливки (`paint-order="stroke"`) поднимает контраст
 * до 6.5–7.5:1, а выноски на бумаге становятся тёмными. На тёмном камне
 * разметка остаётся прежней.
 *
 * Здесь считаются реальные контрасты WCAG (с учётом `opacity` меток из
 * фикстуры) и проверяется итоговая SVG-разметка обоих рендереров: если
 * обводка потеряется в `SceneSvg`/`DioramaSvg`, браузерная проверка
 * `expectPaperLabelsReadable` в `scene-texture` поймает это на кадре.
 */

const CELL = SCENE_CELL_PX;

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [0, 2, 4].map((index) =>
    Number.parseInt(value.slice(index, index + 2), 16),
  ) as [number, number, number];
}

function linear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: readonly number[]): number {
  return (
    0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2])
  );
}

/** WCAG 2.x contrast ratio между двумя цветами. */
function contrast(first: string, second: string): number {
  const a = luminance(hexToRgb(first));
  const b = luminance(hexToRgb(second));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Смешение полупрозрачной подписи с фоном: `opacity` применяется к fill и stroke. */
function blend(
  foreground: string,
  background: string,
  opacity: number,
): string {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  const mixed = fg.map((channel, index) =>
    Math.round(channel * opacity + bg[index] * (1 - opacity)),
  );
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** Теги `<text>` подписей зон/меток (без подписей токенов). */
function zoneLabelTags(markup: string): string[] {
  return markup.match(/<text\b[^>]*data-label-kind="[^"]*"[^>]*>/gu) ?? [];
}

function tokenLabelTags(markup: string): string[] {
  return (
    markup.match(
      /<text\b[^>]*data-testid="(?:diorama-)?token-label"[^>]*>/gu,
    ) ?? []
  );
}

function leaderTags(markup: string): string[] {
  return markup.match(/<line\b[^>]*data-testid="[^"]*-leader"[^>]*>/gu) ?? [];
}

function renderFlat(
  markupModel: ReturnType<typeof toRenderModelFromRecord>,
): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, {
      scene: markupModel,
      fit: 'content',
      fitAspect: 4 / 3,
    }),
  );
}

function renderDiorama(
  markupModel: ReturnType<typeof toRenderModelFromRecord>,
): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, {
      scene: markupModel,
      fit: 'content',
      fitAspect: 4 / 3,
    }),
  );
}

const HALO = SCENE_PALETTE.tokenLabelHalo;

describe('подписи зон и меток на paper: контраст', () => {
  it('золото без обводки на бумаге ниже 4.5:1 — причина обводки', () => {
    expect(
      contrast(SCENE_PALETTE.markerLabel, SCENE_PALETTE.paperBase),
    ).toBeLessThan(4.5);
    expect(
      contrast(SCENE_PALETTE.zoneLabel, SCENE_PALETTE.paperBase),
    ).toBeLessThan(4.5);
  });

  it('обводка tokenLabelHalo даёт ≥4.5:1 при непрозрачности меток фикстуры', () => {
    // `opacity` метки применяется к заливке и обводке вместе, поэтому
    // считаем смешение с бумагой при всех прозрачностях из showcase.
    const opacities = new Set<number>([1]);
    for (const primitive of TEXTURE_PRIMITIVES) {
      if (primitive.kind === 'label' || primitive.label !== undefined) {
        opacities.add(primitive.opacity ?? 1);
      }
    }
    for (const opacity of opacities) {
      for (const [name, fill] of [
        ['markerLabel', SCENE_PALETTE.markerLabel],
        ['zoneLabel', SCENE_PALETTE.zoneLabel],
      ] as const) {
        const ratio = contrast(
          blend(fill, SCENE_PALETTE.paperBase, opacity),
          blend(HALO, SCENE_PALETTE.paperBase, opacity),
        );
        expect(
          ratio,
          `${name} на обводке при opacity ${opacity}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Непрозрачная обводка: запас до 4.5:1 заметный (6.5–7.5:1).
    expect(contrast(SCENE_PALETTE.zoneLabel, HALO)).toBeGreaterThanOrEqual(6);
    expect(contrast(SCENE_PALETTE.markerLabel, HALO)).toBeGreaterThanOrEqual(7);
  });

  it('сетка на бумаге остаётся читаемой', () => {
    expect(
      contrast(SCENE_PALETTE.gridOnPaper, SCENE_PALETTE.paperBase),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('paper: обводка и выноски в разметке рендереров', () => {
  const model = toRenderModelFromRecord(TEXTURE_SHOWCASE_RECORD);
  const expectedLabels = model.primitives.filter(
    (primitive) => primitive.kind === 'label' || primitive.label !== undefined,
  ).length;

  for (const [name, markup] of [
    ['SceneSvg', renderFlat(model)],
    ['DioramaSvg', renderDiorama(model)],
  ] as const) {
    it(`${name}: у каждой подписи зоны/метки тёмная обводка`, () => {
      const tags = zoneLabelTags(markup);
      expect(tags.length, 'подписи зон/меток в разметке').toBe(expectedLabels);
      for (const tag of tags) {
        expect(tag, `обводка подписи: ${tag}`).toContain(`stroke="${HALO}"`);
        expect(tag, `толщина обводки: ${tag}`).toContain(
          `stroke-width="${CELL * 0.06}"`,
        );
        expect(tag, `обводка под заливкой: ${tag}`).toContain(
          'paint-order="stroke"',
        );
      }
    });

    it(`${name}: подписи токенов по-прежнему с обводкой`, () => {
      const tags = tokenLabelTags(markup);
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag, `обводка подписи токена: ${tag}`).toContain(
          `stroke="${HALO}"`,
        );
        expect(tag).toContain('paint-order="stroke"');
      }
    });

    it(`${name}: выноски на бумаге тёмные`, () => {
      const tags = leaderTags(markup);
      expect(tags.length, 'выноски сдвинутых подписей').toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag, `выноска на бумаге: ${tag}`).toContain(`stroke="${HALO}"`);
      }
    });
  }
});

describe('тёмный камень: подписи зон/меток без новых атрибутов', () => {
  const model = toRenderModelFromRecord(
    makeTestScene({
      background: 'stone-dark',
      primitives: [
        {
          id: 'sp_label',
          kind: 'label',
          x: 4,
          y: 2,
          text: 'Title',
          opacity: 1,
        },
        {
          id: 'sp_zone',
          kind: 'rect',
          role: 'floor',
          x: 2,
          y: 4,
          w: 3,
          h: 2,
          label: 'Zone',
          opacity: 1,
        },
      ],
    }),
  );

  for (const [name, markup] of [
    ['SceneSvg', renderFlat(model)],
    ['DioramaSvg', renderDiorama(model)],
  ] as const) {
    it(`${name}: прежние заливки и никакой обводки у зон/меток`, () => {
      const tags = zoneLabelTags(markup);
      expect(tags.length).toBe(2);
      for (const tag of tags) {
        expect(tag, `без обводки: ${tag}`).not.toContain('stroke=');
        expect(tag, `без paint-order: ${tag}`).not.toContain('paint-order=');
      }
      expect(markup).toContain(`fill="${SCENE_PALETTE.markerLabel}"`);
      expect(markup).toContain(`fill="${SCENE_PALETTE.zoneLabel}"`);
    });
  }
});
