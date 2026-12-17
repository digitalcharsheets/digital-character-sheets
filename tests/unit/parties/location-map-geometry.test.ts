import { describe, expect, it } from 'vitest';

import {
  autoArrange,
  findPlacementBlocker,
  planPlacementMoves,
  rectsOverlap,
  snapPlacement,
  type AutoArrangeScene,
  type PlacedRect,
} from '@/components/parties/location-map-geometry';

/**
 * Чистая геометрия сборки локации: холст фиксированный, координаты в клетках.
 * Тесты держат инварианты, которые нельзя увидеть в браузере: магнит к
 * соседям и холсту, запрет наложения, упаковку авто-раскладки, планировщик
 * переносов без промежуточных пересечений и точки стрелок переходов.
 */

const CANVAS_48 = { cols: 48, rows: 32 };
const CANVAS_72 = { cols: 72, rows: 48 };

function rect(
  sceneId: string,
  x: number,
  y: number,
  cols = 24,
  rows = 16,
): PlacedRect {
  return { sceneId, x, y, cols, rows };
}

describe('коллизии и попадание в холст', () => {
  it('вплотную стоящие сцены не пересекаются, наложение ловится по id', () => {
    expect(rectsOverlap(rect('a', 0, 0), rect('b', 24, 0))).toBe(false);
    expect(rectsOverlap(rect('a', 0, 0), rect('b', 23, 0))).toBe(true);
    const rects = [rect('a', 0, 0), rect('b', 24, 0, 16, 12)];
    expect(findPlacementBlocker(rects, rect('moving', 28, 2, 8, 8))).toBe('b');
    expect(
      findPlacementBlocker(rects, rect('moving', 24, 12, 24, 16)),
    ).toBeNull();
    // Собственная старая позиция не считается препятствием.
    expect(findPlacementBlocker(rects, rect('a', 0, 0))).toBeNull();
  });
});

describe('магнит к краям соседей и холста', () => {
  const others = [rect('hall', 0, 0), rect('corridor', 24, 0, 16, 12)];

  it('притягивает к стыку с соседом и подсвечивает стык направляющей', () => {
    // Сырая позиция 24.6 — в пределах клетки от правого края hall (24).
    const snap = snapPlacement({
      rawX: 24.6,
      rawY: 0,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others,
      canvas: CANVAS_48,
    });
    expect(snap).toMatchObject({
      x: 24,
      y: 0,
      snappedX: true,
      snappedY: true,
      guideX: 24,
    });
    expect(snap.touching).toContain('hall');
  });

  it('притягивает к стыку с соседом у края холста, направляющая — по стыку', () => {
    const snap = snapPlacement({
      rawX: 23.4,
      rawY: 0,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others: [rect('hall', 0, 0)],
      canvas: CANVAS_48,
    });
    // 23.4 ближе к 24, чем к чему-либо ещё; в 24 сходятся стык с hall и
    // правый край холста. Направляющая показывает стык, а не рамку.
    expect(snap.x).toBe(24);
    expect(snap.guideX).toBe(24);
    expect(snap.snappedX).toBe(true);
    expect(snap.touching).toEqual(['hall']);
  });

  it('без соседей притягивает к краю холста', () => {
    const snap = snapPlacement({
      rawX: 23.4,
      rawY: 0,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others: [],
      canvas: CANVAS_48,
    });
    expect(snap.x).toBe(24);
    expect(snap.guideX).toBe(48);
    expect(snap.snappedX).toBe(true);
    expect(snap.touching).toEqual([]);
  });

  it('выравнивание по краю соседа без стыка: направляющая есть, касания нет', () => {
    const snap = snapPlacement({
      rawX: 24.4,
      rawY: 16.2,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others: [rect('hall', 0, 0)],
      canvas: CANVAS_48,
    });
    // X притянут к 24 (левый край hall), Y — к 16 (нижний край hall).
    expect(snap.x).toBe(24);
    expect(snap.y).toBe(16);
    expect(snap.guideX).toBe(24);
    expect(snap.guideY).toBe(16);
    // Плитка касается соседа только углом: стыка нет, подсвечивать нечего.
    expect(snap.touching).toEqual([]);
  });

  it('дальше одной клетки магнит не срабатывает — позиция округляется', () => {
    const snap = snapPlacement({
      rawX: 21.4,
      rawY: 10.4,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others: [rect('hall', 0, 0)],
      canvas: CANVAS_48,
    });
    expect(snap.x).toBe(21);
    expect(snap.y).toBe(10);
    expect(snap.snappedX).toBe(false);
    expect(snap.snappedY).toBe(false);
    expect(snap.guideX).toBeNull();
    expect(snap.guideY).toBeNull();
    expect(snap.touching).toEqual([]);
  });

  it('наложение не запрещается: карта показывает его призраком и не коммитит', () => {
    const snap = snapPlacement({
      rawX: 0.2,
      rawY: 0.2,
      moving: { sceneId: 'east', cols: 12, rows: 8 },
      others: [rect('hall', 0, 0)],
      canvas: CANVAS_48,
    });
    expect(snap.x).toBe(0);
    expect(snap.y).toBe(0);
    expect(
      findPlacementBlocker(others, {
        sceneId: 'east',
        x: snap.x,
        y: snap.y,
        cols: 12,
        rows: 8,
      }),
    ).toBe('hall');
  });

  it('не выходит за холст даже при перетаскивании за край', () => {
    const snap = snapPlacement({
      rawX: 100,
      rawY: -3,
      moving: { sceneId: 'east', cols: 24, rows: 16 },
      others: [],
      canvas: CANVAS_48,
    });
    expect(snap.x).toBe(24);
    expect(snap.y).toBe(0);
    expect(snap.guideX).toBe(48);
  });
});

describe('авто-раскладка', () => {
  const scenes = (
    ...items: Array<[string, number, number, number, number]>
  ): AutoArrangeScene[] =>
    items.map(([sceneId, x, y, cols, rows], order) => ({
      sceneId,
      x,
      y,
      cols,
      rows,
      order,
    }));

  it('«Сеткой»: 24×16 на 48×32 — две колонки, порядок сверху вниз и слева направо', () => {
    const result = autoArrange(
      'grid',
      scenes(
        ['hall', 0, 0, 24, 16],
        ['corridor', 24, 0, 16, 12],
        ['east', 24, 12, 24, 16],
      ),
      CANVAS_48,
    );
    expect(result).toEqual({
      ok: true,
      placements: [
        { sceneId: 'hall', x: 0, y: 0 },
        { sceneId: 'corridor', x: 24, y: 0 },
        { sceneId: 'east', x: 0, y: 16 },
      ],
    });
  });

  it('пять сцен 24×16 не влезают в 48×32 и не двигают раскладку', () => {
    const result = autoArrange(
      'grid',
      scenes(
        ['a', 0, 0, 24, 16],
        ['b', 24, 0, 24, 16],
        ['c', 0, 16, 24, 16],
        ['d', 24, 16, 24, 16],
        ['e', 0, 0, 24, 16],
      ),
      CANVAS_48,
    );
    expect(result).toEqual({
      ok: false,
      reason: 'no_space',
      canvas: CANVAS_48,
      needCols: 48,
      needRows: 48,
    });
  });

  it('на 72×48 пять сцен 24×16 упаковываются в три колонки и два ряда', () => {
    const result = autoArrange(
      'grid',
      scenes(
        ['a', 0, 0, 24, 16],
        ['b', 24, 0, 24, 16],
        ['c', 0, 16, 24, 16],
        ['d', 24, 16, 24, 16],
        ['e', 0, 0, 24, 16],
      ),
      CANVAS_72,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Сцены с одинаковым (0,0) сортируются по `order`: a раньше e.
    expect(result.placements).toEqual([
      { sceneId: 'a', x: 0, y: 0 },
      { sceneId: 'e', x: 24, y: 0 },
      { sceneId: 'b', x: 48, y: 0 },
      { sceneId: 'c', x: 0, y: 16 },
      { sceneId: 'd', x: 24, y: 16 },
    ]);
  });

  it('16×12 в 48×32 дают три колонки', () => {
    const result = autoArrange(
      'grid',
      scenes(['a', 0, 0, 16, 12], ['b', 16, 0, 16, 12], ['c', 32, 0, 16, 12]),
      CANVAS_48,
    );
    expect(result).toEqual({
      ok: true,
      placements: [
        { sceneId: 'a', x: 0, y: 0 },
        { sceneId: 'b', x: 16, y: 0 },
        { sceneId: 'c', x: 32, y: 0 },
      ],
    });
  });

  it('«В ряд» и «В колонку»: нехватка места возвращает нужные размеры', () => {
    const three = scenes(
      ['a', 0, 0, 24, 16],
      ['b', 24, 0, 24, 16],
      ['c', 0, 16, 24, 16],
    );
    expect(autoArrange('row', three, CANVAS_48)).toEqual({
      ok: false,
      reason: 'no_space',
      canvas: CANVAS_48,
      needCols: 72,
      needRows: 16,
    });
    expect(autoArrange('row', three, CANVAS_72)).toEqual({
      ok: true,
      placements: [
        { sceneId: 'a', x: 0, y: 0 },
        { sceneId: 'b', x: 24, y: 0 },
        { sceneId: 'c', x: 48, y: 0 },
      ],
    });
    expect(autoArrange('column', three, CANVAS_48)).toEqual({
      ok: false,
      reason: 'no_space',
      canvas: CANVAS_48,
      needCols: 24,
      needRows: 48,
    });
    expect(
      autoArrange(
        'column',
        scenes(['a', 0, 0, 24, 16], ['b', 24, 0, 24, 16]),
        CANVAS_48,
      ),
    ).toEqual({
      ok: true,
      placements: [
        { sceneId: 'a', x: 0, y: 0 },
        { sceneId: 'b', x: 0, y: 16 },
      ],
    });
  });
});

describe('планировщик переносов авто-раскладки', () => {
  it('уже разложенные сцены не двигаются', () => {
    const current = [rect('a', 0, 0), rect('b', 24, 0)];
    const targets = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 24, y: 0 }],
    ]);
    expect(planPlacementMoves(current, targets, CANVAS_48)).toEqual([]);
  });

  it('свободные цели переносятся напрямую, без парковки', () => {
    const current = [rect('a', 24, 16), rect('b', 0, 0), rect('c', 24, 0)];
    const targets = new Map([
      ['a', { x: 0, y: 16 }],
      ['b', { x: 0, y: 0 }],
      ['c', { x: 24, y: 0 }],
    ]);
    expect(planPlacementMoves(current, targets, CANVAS_48)).toEqual([
      { sceneId: 'a', x: 0, y: 16 },
    ]);
  });

  it('обмен двух сцен на полностью занятом холсте невозможен — план null', () => {
    const current = [
      rect('a', 0, 0, 24, 16),
      rect('b', 24, 0, 24, 16),
      rect('c', 0, 16, 24, 16),
      rect('d', 24, 16, 24, 16),
    ];
    const targets = new Map([
      ['a', { x: 24, y: 0 }],
      ['b', { x: 0, y: 0 }],
      ['c', { x: 0, y: 16 }],
      ['d', { x: 24, y: 16 }],
    ]);
    expect(planPlacementMoves(current, targets, CANVAS_48)).toBeNull();
  });

  it('обмен на 72×48 проходит через свободную парковку', () => {
    const current = [rect('a', 0, 0, 24, 16), rect('b', 24, 0, 24, 16)];
    const targets = new Map([
      ['a', { x: 24, y: 0 }],
      ['b', { x: 0, y: 0 }],
    ]);
    const moves = planPlacementMoves(current, targets, CANVAS_72);
    expect(moves).not.toBeNull();
    // Каждый шаг допустим в текущем состоянии: проверяем симуляцией.
    const state = new Map(current.map((item) => [item.sceneId, { ...item }]));
    for (const move of moves!) {
      const moving = state.get(move.sceneId)!;
      const next = { ...moving, x: move.x, y: move.y };
      for (const other of state.values()) {
        if (other.sceneId === move.sceneId) continue;
        expect(
          rectsOverlap(other, next),
          `${move.sceneId} задел ${other.sceneId}`,
        ).toBe(false);
      }
      state.set(move.sceneId, next);
    }
    for (const [sceneId, target] of targets) {
      expect(state.get(sceneId)).toMatchObject(target);
    }
  });
});
