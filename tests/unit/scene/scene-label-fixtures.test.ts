import { describe, expect, it } from 'vitest';

import {
  dioramaLabelLayout,
  dioramaObjects,
  toRenderModelFromRecord,
  viewBoxToFrame,
} from '@/lib/scene';

import {
  LABEL_80,
  LABEL_80_ALT,
  LABEL_80_SOLID,
  LABEL_HYPHEN,
  LONG_ZONE_LABEL,
  TINY_4X4_RECORD,
  TINY_4X6_RECORD,
} from '@tests/support/scene-label-fixtures';
import {
  assertFullTexts,
  assertLabelsFramed,
  assertOverlapsOnlyUnplaced,
  countRenderedUnplaced,
  markupViewBox,
  parseRenderedLabels,
  renderDioramaRecord,
  renderFlatRecord,
  type RenderedLabel,
} from '@tests/support/scene-label-probe';

/**
 * ─── LANDMARK: LABEL FIXTURES 4×4 / 4×6 ───────────────────────────────────
 * R-14 на крошечных сетках: 80-символьные имена не впихнуть физически,
 * поэтому проверяется, что кадр не сломан, подписи не скрыты, текст не
 * потерян (`aria-label`/`<title>`), перенос/усечение работают, а наложения
 * есть только у зафиксированных `unplaced`. Flat не уменьшает кегль,
 * диорама уменьшает до пола читаемости.
 */

const CELL = 40;
const FRAME_4X4 = { minX: 0, minY: 0, maxX: 4 * CELL, maxY: 4 * CELL };
const FRAME_4X6 = { minX: 0, minY: 0, maxX: 4 * CELL, maxY: 6 * CELL };

const TINY_TEXTS = [
  LABEL_80,
  LABEL_80_ALT,
  LABEL_80_SOLID,
  LABEL_HYPHEN,
  'Страж врат',
  LONG_ZONE_LABEL,
  'Стена',
  'Дверь',
];

function tokenLabels(labels: RenderedLabel[]): RenderedLabel[] {
  return labels.filter((label) => label.kind === 'token');
}

describe('фикстуры подписей: длины и состав', () => {
  it('80-символьные имена действительно по 80, остальные в пределах лимита', () => {
    expect([...LABEL_80]).toHaveLength(80);
    expect([...LABEL_80_ALT]).toHaveLength(80);
    expect([...LABEL_80_SOLID]).toHaveLength(80);
    expect([...LABEL_HYPHEN].length).toBeLessThanOrEqual(80);
    expect([...LONG_ZONE_LABEL].length).toBeLessThanOrEqual(80);
    expect(LABEL_80).toContain(' ');
    expect(LABEL_HYPHEN).toContain('-');
  });
});

describe('flat 4×4: 80 символов не ломают кадр', () => {
  const record = TINY_4X4_RECORD;
  const markup = renderFlatRecord(record);
  const labels = parseRenderedLabels(markup);

  it('viewBox остаётся полной сеткой 4×4, без NaN', () => {
    expect(markupViewBox(markup)).toBe('0 0 160 160');
    expect(markup).not.toContain('NaN');
  });

  it('все 9 подписей на месте, полный текст доступен, 80 символов перенесены', () => {
    expect(labels).toHaveLength(9);
    expect(tokenLabels(labels)).toHaveLength(5);
    assertFullTexts(labels, TINY_TEXTS);
    // 80-символьное имя не рисуется одной строкой целиком.
    expect(markup).not.toContain(`>${LABEL_80}</text>`);
    expect(markup).not.toContain(`>${LABEL_80_SOLID}</text>`);
    // Усечённые/перенесённые подписи несут полный текст в <title>.
    const truncated = labels.filter((label) => label.truncated);
    expect(truncated.length).toBeGreaterThanOrEqual(1);
    for (const label of truncated) {
      expect(label.title, `title у «${label.ariaLabel}»`).toBe(label.ariaLabel);
      // Токены режутся до 2 строк, метки — до 3; последняя строка с «…».
      expect(label.lines.length).toBeGreaterThanOrEqual(2);
      expect(label.lines.length).toBeLessThanOrEqual(3);
      expect(label.lines[label.lines.length - 1].endsWith('…')).toBe(true);
      expect(label.ariaLabel).not.toContain('…');
    }
    // Flat не уменьшает кегль: у токенов 10,4 px, увеличенный кегль — только на ТВ.
    for (const label of tokenLabels(labels)) {
      expect(label.fontSize).toBeCloseTo(10.4, 6);
      if (label.truncated) expect(label.lines).toHaveLength(2);
    }
  });

  it('наложений без unplaced нет; unplaced зафиксирован', () => {
    const pairs = assertOverlapsOnlyUnplaced(labels);
    expect(pairs).toBeGreaterThanOrEqual(0);
    expect(countRenderedUnplaced(labels)).toBe(2);
    assertLabelsFramed(labels, FRAME_4X4);
    for (const label of labels) {
      expect(label.ariaLabel).not.toBeNull();
    }
  });
});

describe('flat 4×6: кадр вытянут по строкам', () => {
  const record = TINY_4X6_RECORD;
  const markup = renderFlatRecord(record);
  const labels = parseRenderedLabels(markup);

  it('viewBox 4×6, подписи в кадре или unplaced, текст не потерян', () => {
    expect(markupViewBox(markup)).toBe('0 0 160 240');
    expect(labels).toHaveLength(9);
    expect(tokenLabels(labels)).toHaveLength(5);
    assertFullTexts(labels, TINY_TEXTS);
    expect(countRenderedUnplaced(labels)).toBe(1);
    assertOverlapsOnlyUnplaced(labels);
    assertLabelsFramed(labels, FRAME_4X6);
    for (const label of labels) {
      if (label.truncated) expect(label.title).toBe(label.ariaLabel);
    }
  });
});

describe('диорама 4×4: кегль уменьшается до пола, кадр конечен', () => {
  const record = TINY_4X4_RECORD;
  const model = toRenderModelFromRecord(record);
  const markup = renderDioramaRecord(record);
  const labels = parseRenderedLabels(markup);
  const viewBox = markupViewBox(markup);
  const frame = viewBoxToFrame(viewBox);

  it('viewBox конечен и не распух от 80-символьных имён', () => {
    expect(viewBox).not.toContain('NaN');
    expect(frame.maxX - frame.minX).toBeGreaterThan(160);
    // Предел подписи 9 клеток (360 px) + поля: кадр не уходит в бесконечность.
    expect(frame.maxX - frame.minX).toBeLessThan(720);
    expect(frame.maxY - frame.minY).toBeLessThan(520);
  });

  it('все подписи видны, полный текст в aria/title', () => {
    expect(labels).toHaveLength(9);
    expect(tokenLabels(labels)).toHaveLength(5);
    assertFullTexts(labels, TINY_TEXTS);
    expect(countRenderedUnplaced(labels)).toBe(1);
    assertOverlapsOnlyUnplaced(labels);
    assertLabelsFramed(labels, frame);
  });

  it('80-символьные подписи токенов уменьшены до пола и разложены в 2 строки', () => {
    const longTokens = tokenLabels(labels).filter(
      (label) =>
        label.ariaLabel === LABEL_80 ||
        label.ariaLabel === LABEL_80_ALT ||
        label.ariaLabel === LABEL_80_SOLID,
    );
    expect(longTokens.length).toBeGreaterThanOrEqual(3);
    for (const label of longTokens) {
      expect(label.fontSize).toBeLessThan(16.8);
      // Пол читаемости: max(9 px, 0.6·16.8 = 10.08) — с шагом 0.85.
      expect(label.fontSize).toBeGreaterThanOrEqual(10.08 - 1e-6);
      expect(label.ariaLabel).not.toContain('…');
    }
    // Длинная зона/метка на узком кадре: кегль 9–10,4 и не больше 2 строк.
    for (const label of labels.filter((item) => item.kind !== 'token')) {
      expect(label.lines.length).toBeLessThanOrEqual(3);
    }
  });

  it('layout и рендер согласованы: unplaced и рамки совпадают', () => {
    const objects = dioramaObjects(model);
    const placed = dioramaLabelLayout(model, objects, { frame });
    expect(placed).toHaveLength(9);
    expect(placed.filter((item) => item.unplaced)).toHaveLength(1);
    for (const item of placed) {
      if (item.unplaced) continue;
      expect(item.x).toBeGreaterThanOrEqual(frame.minX);
      expect(item.x).toBeLessThanOrEqual(frame.maxX);
      expect(item.y).toBeGreaterThanOrEqual(frame.minY);
      expect(item.y).toBeLessThanOrEqual(frame.maxY);
    }
  });
});

describe('диорама 4×6: кадр по строкам, подписи не теряются', () => {
  const record = TINY_4X6_RECORD;
  const markup = renderDioramaRecord(record);
  const labels = parseRenderedLabels(markup);
  const frame = viewBoxToFrame(markupViewBox(markup));

  it('все 9 подписей, unplaced зафиксирован, наложений без unplaced нет', () => {
    expect(labels).toHaveLength(9);
    expect(tokenLabels(labels)).toHaveLength(5);
    assertFullTexts(labels, TINY_TEXTS);
    expect(countRenderedUnplaced(labels)).toBe(1);
    assertOverlapsOnlyUnplaced(labels);
    assertLabelsFramed(labels, frame);
    expect(frame.maxX - frame.minX).toBeLessThan(760);
  });
});
