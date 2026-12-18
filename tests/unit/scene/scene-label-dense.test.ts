import { describe, expect, it } from 'vitest';

import {
  countUnplaced,
  dioramaLabelLayout,
  dioramaObjects,
  toRenderModelFromRecord,
  viewBoxToFrame,
} from '@/lib/scene';

import {
  DENSE_LABEL_RECORD,
  LABEL_80,
  LABEL_80_ALT,
  LABEL_80_SOLID,
  LABEL_HYPHEN,
  LONG_ZONE_LABEL,
} from '@tests/support/scene-label-fixtures';
import {
  assertFullTexts,
  assertLabelsFramed,
  assertOverlapsOnlyUnplaced,
  countRenderedUnplaced,
  markupViewBox,
  overlappingLabelPairs,
  parseRenderedLabels,
  renderDioramaRecord,
  renderFlatRecord,
} from '@tests/support/scene-label-probe';

/**
 * ─── LANDMARK: DENSE LABEL SCENE ──────────────────────────────────────────
 * Плотная сцена 16×12: 16 токенов (центр + углы с 80-символьными именами),
 * длинная зона, стены, дверь и метки. Проверяется, что подписи не скрыты,
 * полный текст доступен, 2D-разводка не оставляет наложений (или фиксирует
 * `unplaced`), а угловые токены и длинные зоны остаются в кадре.
 */

const CELL = 40;
const DENSE_FRAME = { minX: 0, minY: 0, maxX: 16 * CELL, maxY: 12 * CELL };
const TEXTS = [
  LABEL_80,
  LABEL_80_ALT,
  LABEL_80_SOLID,
  LABEL_HYPHEN,
  LONG_ZONE_LABEL,
  'Северная стена',
  'Южная стена',
  'Врата',
  'АЛТАРЬ',
  'Страж A',
  'Страж H',
  'Лучник D',
];

describe('плотная сцена: flat 16×12', () => {
  const markup = renderFlatRecord(DENSE_LABEL_RECORD);
  const labels = parseRenderedLabels(markup);

  it('все 22 подписи видны, полный текст в aria, кадр прежний', () => {
    expect(markupViewBox(markup)).toBe('0 0 640 480');
    expect(markup).not.toContain('NaN');
    expect(labels).toHaveLength(22);
    expect(labels.filter((label) => label.kind === 'token')).toHaveLength(16);
    expect(labels.filter((label) => label.kind === 'zone')).toHaveLength(4);
    expect(labels.filter((label) => label.kind === 'label')).toHaveLength(2);
    assertFullTexts(labels, TEXTS);
    for (const label of labels) {
      expect(label.ariaLabel).not.toBeNull();
    }
    assertLabelsFramed(labels, DENSE_FRAME);
  });

  it('разводка: 0 unplaced, 0 наложений, сдвинутые подписи с выносками', () => {
    expect(countRenderedUnplaced(labels)).toBe(0);
    expect(overlappingLabelPairs(labels)).toEqual([]);
    expect(assertOverlapsOnlyUnplaced(labels)).toBe(0);
    expect(labels.filter((label) => label.moved).length).toBeGreaterThan(0);
    // Flat кегль не уменьшается ни у токенов, ни у зон/меток (метка 0.8×
    // даёт 9,6; сравниваем с округлением до сотых).
    expect(
      new Set(labels.map((label) => Math.round(label.fontSize * 100) / 100)),
    ).toEqual(new Set([10.4, 9.6, 12]));
  });

  it('80-символьные имена у углов перенесены/усечены, но не потеряны', () => {
    const longTokens = labels.filter(
      (label) =>
        label.kind === 'token' &&
        (label.ariaLabel === LABEL_80 ||
          label.ariaLabel === LABEL_80_ALT ||
          label.ariaLabel === LABEL_80_SOLID ||
          label.ariaLabel === LABEL_HYPHEN),
    );
    expect(longTokens).toHaveLength(4);
    for (const label of longTokens) {
      expect(label.lines.length).toBeLessThanOrEqual(2);
      expect(label.ariaLabel).not.toContain('…');
    }
    // Длинная зона на широком кадре помещается в строку (или переносится),
    // но её полный текст доступен.
    const zone = labels.find((label) => label.ariaLabel === LONG_ZONE_LABEL);
    expect(zone).toBeDefined();
    expect(zone!.lines.length).toBeLessThanOrEqual(2);
  });
});

describe('плотная сцена: диорама 16×12', () => {
  const model = toRenderModelFromRecord(DENSE_LABEL_RECORD);
  const markup = renderDioramaRecord(DENSE_LABEL_RECORD);
  const labels = parseRenderedLabels(markup);
  const viewBox = markupViewBox(markup);
  const frame = viewBoxToFrame(viewBox);

  it('все 22 подписи видны, полный текст в aria/title, кадр конечен', () => {
    expect(markup).not.toContain('NaN');
    expect(frame.maxX - frame.minX).toBeGreaterThan(640);
    expect(labels).toHaveLength(22);
    expect(labels.filter((label) => label.kind === 'token')).toHaveLength(16);
    assertFullTexts(labels, TEXTS);
    assertLabelsFramed(labels, frame);
  });

  it('0 unplaced, 0 наложений; длинные имена уменьшены до пола читаемости', () => {
    expect(countRenderedUnplaced(labels)).toBe(0);
    expect(overlappingLabelPairs(labels)).toEqual([]);
    expect(assertOverlapsOnlyUnplaced(labels)).toBe(0);
    const reduced = labels.filter((label) => label.fontSize < 16.8);
    expect(reduced.length).toBeGreaterThan(0);
    for (const label of reduced) {
      expect(label.fontSize).toBeGreaterThanOrEqual(9 - 1e-6);
    }
    // Усечённые подписи несут полный текст в title и не скрыты.
    const truncated = labels.filter((label) => label.truncated);
    expect(truncated.length).toBeLessThanOrEqual(2);
    for (const label of truncated) {
      expect(label.title).toBe(label.ariaLabel);
      expect(label.ariaLabel).not.toContain('…');
    }
  });

  it('layout и рендер согласованы: те же 22 подписи, unplaced 0, рамки в кадре', () => {
    const objects = dioramaObjects(model);
    const placed = dioramaLabelLayout(model, objects, { frame });
    expect(placed).toHaveLength(22);
    expect(countUnplaced(placed)).toBe(0);
    for (const item of placed) {
      expect(item.box.left).toBeGreaterThanOrEqual(frame.minX - 0.01);
      expect(item.box.right).toBeLessThanOrEqual(frame.maxX + 0.01);
      expect(item.box.top).toBeGreaterThanOrEqual(frame.minY - 0.01);
      expect(item.box.bottom).toBeLessThanOrEqual(frame.maxY + 0.02);
    }
  });
});
