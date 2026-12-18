import { describe, expect, it } from 'vitest';

import {
  countUnplaced,
  DIORAMA_LABEL_MAX_WIDTH,
  labelBoxesOverlap,
  layoutLabels,
  wrapLabelForKind,
  wrapLabelText,
  type LabelRequest,
} from '@/lib/scene';

import { LABEL_80, LABEL_80_SOLID } from '@tests/support/scene-label-fixtures';

/**
 * ─── LANDMARK: LABEL LAYOUT ───────────────────────────────────────────────
 * Чистая раскладка подписей (R-14): перенос по словам/дефисам, усечение «…»
 * с полным текстом, уменьшение кегля только в диораме до пола читаемости,
 * приоритеты, вертикальная и 2D-разводка, выноски, `unplaced` вместо
 * скрытия. Ширина — консервативная оценка без DOM, поэтому проверки
 * детерминированы и не зависят от шрифтов браузера.
 */

const FRAME_4X4 = { minX: 0, minY: 0, maxX: 160, maxY: 160 };
const FRAME_WIDE = { minX: 0, minY: 0, maxX: 700, maxY: 400 };

function request(
  overrides: Partial<LabelRequest> & Pick<LabelRequest, 'key'>,
): LabelRequest {
  return {
    text: 'Alpha',
    kind: 'token',
    priority: 1,
    x: 80,
    y: 80,
    fontSize: 10,
    ...overrides,
  };
}

describe('wrapLabelText: слова, дефисы, символы и «…»', () => {
  it('короткий текст не меняется и не нормализует пробелы', () => {
    const wrapped = wrapLabelText('Страж  врат', 10.4, 0, 300, 2);
    expect(wrapped.lines).toEqual(['Страж  врат']);
    expect(wrapped.displayText).toBe('Страж  врат');
    expect(wrapped.truncated).toBe(false);
  });

  it('переносит по словам в две строки без усечения', () => {
    const wrapped = wrapLabelText('Alpha beta gamma delta', 10, 0, 80, 2);
    expect(wrapped.lines).toEqual(['Alpha beta', 'gamma delta']);
    expect(wrapped.displayText).toBe('Alpha beta gamma delta');
    expect(wrapped.truncated).toBe(false);
    expect(wrapped.width).toBeLessThanOrEqual(80);
  });

  it('переносит по дефису: строка заканчивается дефисом, пробел не вставляется', () => {
    const wrapped = wrapLabelText('северо-западный', 10, 0, 70, 2);
    expect(wrapped.lines).toEqual(['северо-', 'западный']);
    // Продолжение слова не получает пробел: textContent совпадает с исходным.
    expect(wrapped.displayText).toBe('северо-западный');
    expect(wrapped.truncated).toBe(false);
  });

  it('неразрывное 80-символьное слово рвётся по символам и усекается «…»', () => {
    const wrapped = wrapLabelText(LABEL_80_SOLID, 10, 0, 100, 2);
    expect(wrapped.lines).toHaveLength(2);
    expect(wrapped.truncated).toBe(true);
    // «Ш» — широкий глиф (1 кегль = 10 px), поэтому в строку влезает 10.
    expect(wrapped.lines[0]).toHaveLength(10);
    expect(wrapped.lines[1].endsWith('…')).toBe(true);
    expect(wrapped.displayText.length).toBeLessThan(LABEL_80_SOLID.length);
    for (const line of wrapped.lines) {
      expect(wrapped.width).toBeLessThanOrEqual(100);
      expect(line.length).toBeGreaterThan(0);
    }
  });

  it('лимит строк зависит от вида: метке можно 3 строки, токену — 2', () => {
    const text = 'one two three four five six';
    const label = wrapLabelForKind(text, 10, 0, 80, 'label');
    expect(label.lines).toEqual(['one two', 'three four', 'five six']);
    expect(label.truncated).toBe(false);
    const token = wrapLabelForKind(text, 10, 0, 80, 'token');
    expect(token.lines).toHaveLength(2);
    expect(token.truncated).toBe(true);
    expect(token.lines[1].endsWith('…')).toBe(true);
  });
});

describe('layoutLabels: кегль, усечение и полный текст', () => {
  it('flat не уменьшает кегль: 80 символов на 4×4 → 2 строки с «…»', () => {
    const [placed] = layoutLabels(
      [
        request({
          key: 'token-1',
          text: LABEL_80,
          x: 80,
          y: 80,
          fontSize: 10.4,
        }),
      ],
      { mode: 'flat', frame: FRAME_4X4 },
    );
    expect(placed.fontSize).toBe(10.4);
    expect(placed.truncated).toBe(true);
    expect(placed.lines).toHaveLength(2);
    expect(placed.lines[1].endsWith('…')).toBe(true);
    // Полный текст не теряется — уходит в title/aria/инспектор.
    expect(placed.fullText).toBe(LABEL_80);
    // Подпись не скрывается: остаётся в кадре и не помечена unplaced.
    expect(placed.unplaced).toBe(false);
    expect(placed.box.left).toBeGreaterThanOrEqual(0);
    expect(placed.box.right).toBeLessThanOrEqual(160);
    expect(placed.box.top).toBeGreaterThanOrEqual(0);
    expect(placed.box.bottom).toBeLessThanOrEqual(160);
  });

  it('диорама уменьшает кегль до пола читаемости и вписывает 80 символов в 2 строки', () => {
    const [placed] = layoutLabels(
      [
        request({
          key: 'token-1',
          text: LABEL_80,
          x: 350,
          y: 200,
          fontSize: 16.8,
        }),
      ],
      { mode: 'diorama', frame: FRAME_WIDE },
    );
    // Пол: max(9 px, 0.6·16.8 = 10.08).
    expect(placed.fontSize).toBeGreaterThanOrEqual(10.08 - 1e-9);
    expect(placed.fontSize).toBeLessThan(16.8);
    expect(placed.truncated).toBe(false);
    expect(placed.lines).toHaveLength(2);
    expect(placed.width).toBeLessThanOrEqual(DIORAMA_LABEL_MAX_WIDTH);
    expect(placed.height).toBeCloseTo(placed.fontSize * 1.25 * 2, 9);
    expect(placed.fullText).toBe(LABEL_80);
  });

  it('узкий кадр диорамы: кегль до пола, затем «…»; текст не теряется', () => {
    const [zone] = layoutLabels(
      [
        request({
          key: 'zone-1',
          text: LABEL_80,
          kind: 'zone',
          priority: 2,
          x: 80,
          y: 80,
          fontSize: 10.4,
        }),
      ],
      { mode: 'diorama', frame: FRAME_4X4 },
    );
    expect(zone.fontSize).toBeCloseTo(9, 9);
    expect(zone.truncated).toBe(true);
    expect(zone.lines).toHaveLength(2);
    expect(zone.lines[1].endsWith('…')).toBe(true);
    expect(zone.fullText).toBe(LABEL_80);
  });
});

describe('layoutLabels: приоритеты, вертикаль и 2D-разводка', () => {
  it('focused → токен → зона/метка → стена: важная остаётся, остальные разводятся', () => {
    const placed = layoutLabels(
      [
        request({ key: 'wall', kind: 'wall', priority: 3, x: 100, y: 100 }),
        request({ key: 'token', kind: 'token', priority: 1, x: 100, y: 100 }),
        request({ key: 'focused', kind: 'token', priority: 0, x: 100, y: 100 }),
        request({ key: 'zone', kind: 'zone', priority: 2, x: 100, y: 100 }),
      ],
      { mode: 'flat', frame: FRAME_WIDE },
    );
    const byKey = new Map(placed.map((item) => [item.key, item]));
    expect(byKey.get('focused')!.moved).toBe(false);
    // Токен уходит вниз на шаг 10·1.25+4 = 16.5; зона — вверх; стена — на
    // второй шаг вниз (первый занят токеном, вверх — зоной).
    expect(byKey.get('token')!.y).toBeCloseTo(116.5, 6);
    expect(byKey.get('zone')!.y).toBeCloseTo(83.5, 6);
    expect(byKey.get('wall')!.y).toBeCloseTo(133, 6);
    for (const key of ['token', 'zone', 'wall']) {
      expect(byKey.get(key)!.moved).toBe(true);
      expect(byKey.get(key)!.leader).not.toBeNull();
    }
    // Порядок результата — как у входа, а не по приоритету.
    expect(placed.map((item) => item.key)).toEqual([
      'wall',
      'token',
      'focused',
      'zone',
    ]);
  });

  it('2D-разводка: при тесном кадре подпись уходит вбок, а не теряется', () => {
    const frame = { minX: 0, minY: 0, maxX: 200, maxY: 40 };
    const requests = [
      request({ key: 'first', x: 100, y: 20, text: 'Alpha' }),
      request({ key: 'second', x: 100, y: 20, text: 'Alpha' }),
    ];
    const without2d = layoutLabels(requests, {
      mode: 'flat',
      frame,
      twoDimensional: false,
    });
    // Первая встаёт на якорь; второй вверх/вниз при высоте кадра 40 не
    // помещается (рамка 12,5 + зазор 4), и без 2D она остаётся на якоре.
    expect(without2d[0].moved).toBe(false);
    expect(without2d[1].unplaced).toBe(true);
    expect(countUnplaced(without2d)).toBe(1);
    expect(without2d.every((item) => !item.moved && item.leader === null)).toBe(
      true,
    );

    const with2d = layoutLabels(requests, { mode: 'flat', frame });
    expect(countUnplaced(with2d)).toBe(0);
    const second = with2d[1];
    expect(second.moved).toBe(true);
    expect(second.y).toBe(20);
    // Ширина «Alpha» — 33,6 px; шаг вбок = ширина + зазор = 37,6.
    expect(second.x).toBeCloseTo(137.6, 6);
    expect(second.box.left).toBeCloseTo(120.8, 6);
    expect(second.leader).toEqual({
      x1: 100,
      y1: 20,
      x2: 119.8,
      y2: 20,
    });
    expect(labelBoxesOverlap(with2d[0].box, with2d[1].box)).toBe(false);
  });

  it('если места нет совсем — подпись остаётся на якоре и помечается unplaced', () => {
    const out = layoutLabels(
      [request({ key: 'a', x: 50, y: 6 }), request({ key: 'b', x: 50, y: 6 })],
      { mode: 'flat', frame: { minX: 0, minY: 0, maxX: 200, maxY: 12 } },
    );
    expect(countUnplaced(out)).toBe(2);
    for (const item of out) {
      expect(item.moved).toBe(false);
      expect(item.leader).toBeNull();
      expect(item.y).toBe(6);
    }
  });

  it('детерминизм: повторная раскладка совпадает байт-в-байт', () => {
    const requests = [
      request({ key: 'a', text: LABEL_80, x: 100, y: 100, fontSize: 12 }),
      request({ key: 'b', text: 'Страж', x: 100.5, y: 100, fontSize: 12 }),
      request({ key: 'c', text: 'Alpha beta gamma', x: 100, y: 100.5 }),
    ];
    const first = layoutLabels(requests, { mode: 'flat', frame: FRAME_4X4 });
    const second = layoutLabels(requests, { mode: 'flat', frame: FRAME_4X4 });
    expect(second).toEqual(first);
  });
});
