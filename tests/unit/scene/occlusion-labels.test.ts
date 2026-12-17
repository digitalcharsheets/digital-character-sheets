import { describe, expect, it } from 'vitest';

import {
  declutterLabels,
  dioramaLabelLayout,
  dioramaObjects,
  dioramaViewBox,
  toRenderModelFromRecord,
  viewBoxToFrame,
  type LabelCandidate,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: LABEL DECLUTTER ────────────────────────────────────────────
 * Подписи всегда видны: при коллизии они разводятся по вертикали шагом
 * `fontSize * 1.25 + 4`, приоритет — focused → токены → зоны, и только при
 * реальном сдвиге появляется выноска. Тесты фиксируют шаг, стороны поиска,
 * границы кадра и приоритеты.
 */

function candidate(
  overrides: Partial<LabelCandidate> & Pick<LabelCandidate, 'key'>,
): LabelCandidate {
  return {
    text: 'Alpha',
    x: 100,
    y: 100,
    fontSize: 10,
    priority: 1,
    baseline: 'middle',
    ...overrides,
  };
}

describe('declutterLabels: шаг, приоритет и кадр', () => {
  it('без коллизий подписи остаются на месте, без moved и выноски', () => {
    const out = declutterLabels(
      [
        candidate({ key: 'a', x: 40, y: 40 }),
        candidate({ key: 'b', x: 200, y: 40 }),
        candidate({ key: 'c', x: 120, y: 120 }),
      ],
      { minX: 0, minY: 0, maxX: 300, maxY: 200 },
    );
    expect(out.map((item) => item.key)).toEqual(['a', 'b', 'c']);
    for (const item of out) {
      expect(item.moved).toBe(false);
      expect(item.leader).toBeNull();
      expect(item.x).toBe(item.from.x);
      expect(item.y).toBe(item.from.y);
    }
  });

  it('коллизия: важная подпись остаётся, остальные разводятся шагом font*1.25+4', () => {
    // Все три в одной точке; focused (priority 0) встаёт первым.
    const out = declutterLabels(
      [
        candidate({ key: 'token-a', text: 'Alpha', priority: 1 }),
        candidate({ key: 'token-b', text: 'Beta', priority: 1 }),
        candidate({ key: 'focused', text: 'Gamma', priority: 0 }),
      ],
      { minX: 0, minY: 0, maxX: 300, maxY: 200 },
    );
    const [first, second, focused] = out;
    expect(focused.y).toBe(100);
    expect(focused.moved).toBe(false);
    expect(focused.leader).toBeNull();

    // Шаг 10 * 1.25 + 4 = 16.5; первая по приоритету идёт вниз, вторая — вверх.
    expect(first.y).toBeCloseTo(116.5, 6);
    expect(first.moved).toBe(true);
    expect(first.leader).toEqual({
      x1: 100,
      y1: 100,
      x2: 100,
      // Верхний край сдвинутой подписи: 116.5 - 6.25 - 1.
      y2: 109.25,
    });
    expect(second.y).toBeCloseTo(83.5, 6);
    expect(second.moved).toBe(true);
    expect(second.leader).toEqual({
      x1: 100,
      y1: 100,
      x2: 100,
      // Нижний край сдвинутой вверх подписи: 83.5 + 6.25 + 1.
      y2: 90.75,
    });
  });

  it('подписи на одной высоте, но далеко по X, не считаются коллизией', () => {
    const out = declutterLabels([
      candidate({ key: 'a', x: 40, y: 100, text: 'Alpha' }),
      candidate({ key: 'b', x: 240, y: 100, text: 'Beta' }),
    ]);
    expect(out.every((item) => !item.moved)).toBe(true);
  });

  it('у нижнего края кадра сдвиг идёт вверх, а не за кадр', () => {
    // focused в (50;100), token в (50;100): вниз 116.5 уже за maxY=110.
    const out = declutterLabels(
      [
        candidate({ key: 'token', x: 50, y: 100, priority: 1 }),
        candidate({ key: 'focused', x: 50, y: 100, priority: 0 }),
      ],
      { minX: 0, minY: 0, maxX: 200, maxY: 110 },
    );
    const token = out.find((item) => item.key === 'token')!;
    expect(token.moved).toBe(true);
    expect(token.y).toBeCloseTo(83.5, 6);
    expect(token.leader?.y2).toBeCloseTo(90.75, 6);
  });

  it('если места в кадре нет — подпись остаётся как есть, без moved/выноски', () => {
    // Кадр ниже шага: и вниз, и вверх выйти нельзя.
    const out = declutterLabels(
      [
        candidate({ key: 'a', x: 50, y: 6, fontSize: 10 }),
        candidate({ key: 'b', x: 50, y: 6, fontSize: 10 }),
      ],
      { minX: 0, minY: 0, maxX: 200, maxY: 12 },
    );
    for (const item of out) {
      expect(item.moved).toBe(false);
      expect(item.leader).toBeNull();
      expect(item.y).toBe(6);
    }
  });

  it('viewBoxToFrame разбирает строку viewBox; битый viewBox — без границ', () => {
    expect(viewBoxToFrame('-10 -20 100 50')).toEqual({
      minX: -10,
      minY: -20,
      maxX: 90,
      maxY: 30,
    });
    const broken = viewBoxToFrame('nope');
    expect(broken.minX).toBe(-Infinity);
    expect(broken.maxY).toBe(Infinity);
  });
});

describe('dioramaLabelLayout: подписи токенов и зон', () => {
  function longPair(primitives: ScenePrimitive[] = []) {
    const tokens: SceneToken[] = [
      {
        id: 'tk_a',
        kind: 'pc',
        label: 'Drowned guard',
        x: 9,
        y: 8,
        size: 1,
        visible: true,
        showHp: false,
      },
      {
        id: 'tk_b',
        kind: 'npc',
        label: 'Drowned sentinel',
        x: 9.5,
        y: 8,
        size: 1,
        visible: true,
        showHp: false,
      },
    ];
    const model = toRenderModelFromRecord(
      makeTestScene({ tokens, primitives }),
    );
    return { model, objects: dioramaObjects(model) };
  }

  it('длинные имена соседних токенов разводятся; сдвинутая подпись получает выноску', () => {
    const { model, objects } = longPair();
    const labels = dioramaLabelLayout(model, objects, {
      frame: viewBoxToFrame(dioramaViewBox(model)),
    });
    const tokenLabels = labels.filter((label) => label.kind === 'token');
    expect(tokenLabels.map((label) => label.tokenId)).toEqual(['tk_a', 'tk_b']);
    const [first, second] = tokenLabels;
    expect(first.moved).toBe(false);
    expect(first.leader).toBeNull();
    expect(second.moved).toBe(true);
    // Шаг для кегля 16.8: 16.8 * 1.25 + 4 = 25.
    expect(second.y - second.from.y).toBeCloseTo(25, 6);
    expect(second.leader).not.toBeNull();
    expect(second.leader!.x1).toBeCloseTo(second.from.x, 6);
    expect(second.leader!.y1).toBeCloseTo(second.from.y, 6);
    // Выноска заканчивается у верхнего края сдвинутой подписи, а не в центре.
    expect(second.leader!.y2).toBeLessThan(second.y);
    expect(second.leader!.y2).toBeGreaterThan(second.from.y);
  });

  it('focused-подпись важнее: она остаётся, соседняя уходит вверх/вниз', () => {
    const { model, objects } = longPair();
    const labels = dioramaLabelLayout(model, objects, {
      focusedTokenIds: ['tk_b'],
      frame: viewBoxToFrame(dioramaViewBox(model)),
    });
    const first = labels.find((label) => label.tokenId === 'tk_a')!;
    const second = labels.find((label) => label.tokenId === 'tk_b')!;
    expect(second.moved).toBe(false);
    expect(first.moved).toBe(true);
    expect(first.leader).not.toBeNull();
  });

  it('подпись зоны тоже может сдвигаться и получает выноску', () => {
    // Центр зоны в (10.25; 9.25) проецируется в ту же точку, что подпись
    // токена (34.64; ~390): токен важнее, зона уступает и сдвигается.
    const { model, objects } = longPair([
      {
        id: 'sp_floor',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 9.25,
        y: 8.25,
        w: 2,
        h: 2,
        label: 'Hall',
      },
    ]);
    const labels = dioramaLabelLayout(model, objects, {
      frame: viewBoxToFrame(dioramaViewBox(model)),
    });
    const zone = labels.find((label) => label.kind === 'zone')!;
    expect(zone.text).toBe('Hall');
    expect(zone.moved).toBe(true);
    expect(zone.leader).not.toBeNull();
    // Токен-подпись имеет приоритет и остаётся на исходной позиции.
    const firstToken = labels.find((label) => label.tokenId === 'tk_a')!;
    expect(firstToken.moved).toBe(false);
  });
});
