import { describe, expect, it } from 'vitest';

import {
  makeEllipse,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcLengthOf,
  arcPoint,
  createdArcs,
  splitWallAt as cut,
  expectBoundsClose,
  expectValidScene,
  KNIFE_WATER_ELLIPSE as FILLED,
  point,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: FILLED ELLIPSE → ARCS ────────────────────────
 * Заполненный эллипс (не-стена) режется бесконечной прямой на две ЗАКРЫТЫЕ
 * `arc` (дуга + хорда): углы — из аналитического пересечения с эллипсом,
 * концы точные (off-grid), 32-угольника и `polygon`-блоков нет. Первой идёт
 * положительная сторона прямой; подпись — у большей половины, при равенстве
 * у первой. Касание/промах/вырожденный вход — `null` (no-op).
 */

const GROUP = 'grp_0000000002';
const KEEPER: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(16, 2), point(20, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
};

describe('split: заполненный круг → две closed arc', () => {
  it('горизонтальный разрез: ровные полукруги с точными углами, стиль и подпись сохранены', () => {
    const result = cut(FILLED, point(0, 8), point(16, 8))!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([FILLED.id]);
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    expect(result.createdIds).toEqual(arcs.map((arc) => arc.id));
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    const [bottom, top] = arcs;
    // Положительная сторона прямой y=8 — низ (y > 8), она первая.
    expect(bottom).toMatchObject({
      kind: 'arc',
      role: 'water',
      opacity: 0.7,
      dash: true,
      dashSpacing: 3,
      groupId: GROUP,
      label: 'Озеро',
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      closed: true,
      start: 0,
      end: 180,
    });
    expect(top).toMatchObject({
      kind: 'arc',
      role: 'water',
      opacity: 0.7,
      dash: true,
      groupId: GROUP,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      closed: true,
      start: 180,
      end: 360,
    });
    expect(top.label).toBeUndefined();
    expect(bottom).not.toHaveProperty('width');
    expect(top).not.toHaveProperty('width');
    // Замкнутая дуга — дуга + хорда: габариты ровных полукругов.
    expect(primitiveBounds(bottom)).toEqual({ x: 5, y: 8, w: 6, h: 3 });
    expect(primitiveBounds(top)).toEqual({ x: 5, y: 5, w: 6, h: 3 });
    // Углы точные, длины полукругов равны половине окружности.
    expect(arcLengthOf(bottom)).toBeCloseTo(Math.PI * 3, 9);
    expect(arcLengthOf(top)).toBeCloseTo(Math.PI * 3, 9);
    expectValidScene(result.scene);
  });

  it('вертикальный разрез: левая (положительная) половина первая', () => {
    const result = cut(FILLED, point(8, 0), point(8, 16))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [left, right] = arcs;
    expect(left).toMatchObject({ start: 90, end: 270, closed: true });
    expect(right).toMatchObject({ start: 270, end: 450, closed: true });
    expectBoundsClose(primitiveBounds(left), { x: 5, y: 5, w: 3, h: 6 });
    expectBoundsClose(primitiveBounds(right), { x: 8, y: 5, w: 3, h: 6 });
    expect(arcPoint(left, 180).x).toBeCloseTo(5, 9);
    expect(arcPoint(left, 180).y).toBeCloseTo(8, 9);
    expect(arcLengthOf(left)).toBeCloseTo(Math.PI * 3, 9);
    expectValidScene(result.scene);
  });

  it('диагональный разрез 45°: углы пересечения точные, а не привязанные к 0.5', () => {
    // Прямая y=x через центр (8,8): пересечения на 45° и 225°.
    const result = cut(FILLED, point(4, 4), point(12, 12))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [positive, negative] = arcs;
    expect(positive.start).toBeCloseTo(45, 9);
    expect(positive.end).toBeCloseTo(225, 9);
    expect(negative.start).toBeCloseTo(225, 9);
    expect(negative.end).toBeCloseTo(405, 9);
    // Обе половины — ровные полукруги: сумма дуг равна окружности.
    expect(arcLengthOf(positive)).toBeCloseTo(Math.PI * 3, 9);
    expect(arcLengthOf(negative)).toBeCloseTo(Math.PI * 3, 9);
    expect(arcLengthOf(positive) + arcLengthOf(negative)).toBeCloseTo(
      2 * Math.PI * 3,
      9,
    );
    // Концы дуг — точные точки на окружности и на прямой y=x (off-grid).
    for (const arc of arcs) {
      for (const end of [arc.start, arc.end]) {
        const contact = arcPoint(arc, end);
        expect(Math.hypot(contact.x - 8, contact.y - 8)).toBeCloseTo(3, 9);
        expect(contact.x).toBeCloseTo(contact.y, 9);
      }
    }
    // Диагональные точки — не на сетке 0.5, но в пределах карты.
    const hit = arcPoint(positive, 45);
    expect(Number.isInteger(hit.x * 2)).toBe(false);
    expectValidScene(result.scene);
    // Равные половины — подпись у первой.
    expect(positive.label).toBe('Озеро');
    expect(negative.label).toBeUndefined();
  });

  it('внецентровый разрез: положительная (большая) половина первая, подпись у неё', () => {
    // y=7: круг (8,8), r=3 пересекается на 199.47° и 340.53°; низ больше.
    const result = cut(FILLED, point(0, 7), point(16, 7))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [big, small] = arcs;
    const delta = (Math.asin(1 / 3) * 180) / Math.PI;
    expect(small.start).toBeCloseTo(180 + delta, 9);
    expect(small.end).toBeCloseTo(360 - delta, 9);
    expect(big.start).toBeCloseTo(360 - delta, 9);
    expect(big.end).toBeCloseTo(540 + delta, 9);
    expect(big.label).toBe('Озеро');
    expect(small.label).toBeUndefined();
    // Концы лежат на прямой y=7 точно; x off-grid (не 0.5).
    for (const arc of arcs) {
      for (const end of [arc.start, arc.end]) {
        const contact = arcPoint(arc, end);
        expect(contact.y).toBeCloseTo(7, 9);
      }
    }
    expect(arcPoint(small, small.start).x).toBeCloseTo(
      8 - 3 * Math.sqrt(8 / 9),
      9,
    );
    expect(Number.isInteger(arcPoint(small, small.start).x * 2)).toBe(false);
    // Габариты: у малой (верхней) дуги крайние точки — на пересечениях, а
    // не в осях, потому что ось X (180°) в её дугу не входит.
    const top = primitiveBounds(small);
    expect(top.y).toBeCloseTo(5, 9);
    expect(top.x).toBeCloseTo(8 - 3 * Math.sqrt(8 / 9), 9);
    expect(top.x + top.w).toBeCloseTo(8 + 3 * Math.sqrt(8 / 9), 9);
    expect(big.label).toBe('Озеро');
    expectValidScene(result.scene);
  });

  it('почти касательная прямая: остаются две дуги, подпись у большой', () => {
    const result = cut(FILLED, point(5.01, 0), point(5.01, 16))!;
    expect(result).not.toBeNull();
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [small, big] = arcs;
    const delta = (Math.acos(2.99 / 3) * 180) / Math.PI;
    expect(small.start).toBeCloseTo(180 - delta, 8);
    expect(small.end).toBeCloseTo(180 + delta, 8);
    expect(small.label).toBeUndefined();
    expect(big.label).toBe('Озеро');
    expect(big.start).toBeCloseTo(180 + delta, 8);
    expect(big.end).toBeCloseTo(540 - delta, 8);
    expectValidScene(result.scene);
  });
});

describe('split: заполненный эллипс (rx ≠ ry)', () => {
  // Центр (8,8), полуоси 4 и 2: makeEllipse(4,6)-(12,10).
  const OVAL: SceneShapePrimitive = {
    ...makeEllipse(GRID, point(4, 6), point(12, 10), 'hazard')!,
    id: 'sp_0000000002',
  };

  it('горизонтальный разрез сохраняет rx/ry и даёт ровные половины', () => {
    const result = cut(OVAL, point(0, 8), point(16, 8))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [bottom, top] = arcs;
    expect(bottom).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 2,
      start: 0,
      end: 180,
      closed: true,
      role: 'hazard',
    });
    expect(top).toMatchObject({ start: 180, end: 360 });
    expect(primitiveBounds(bottom)).toEqual({ x: 4, y: 8, w: 8, h: 2 });
    expect(primitiveBounds(top)).toEqual({ x: 4, y: 6, w: 8, h: 2 });
    // Симметричные половины: длины дуг равны, сумма — периметр эллипса
    // (приближение Рамануджана для полуосей 4 и 2).
    const perimeter =
      Math.PI * (3 * (4 + 2) - Math.sqrt((3 * 4 + 2) * (4 + 3 * 2)));
    expect(arcLengthOf(bottom)).toBeCloseTo(arcLengthOf(top), 9);
    expect(arcLengthOf(bottom) + arcLengthOf(top)).toBeCloseTo(perimeter, 2);
    expectValidScene(result.scene);
  });

  it('диагональный разрез: углы из пересечения y=x с эллипсом, дуги строгие', () => {
    const result = cut(OVAL, point(4, 4), point(12, 12))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [positive, negative] = arcs;
    const theta = (Math.atan(2) * 180) / Math.PI;
    expect(positive.start).toBeCloseTo(theta, 9);
    expect(positive.end).toBeCloseTo(theta + 180, 9);
    expect(negative.start).toBeCloseTo(theta + 180, 9);
    expect(negative.end).toBeCloseTo(theta + 360, 9);
    // Габариты положительной половины: оси внутри дуги + точки пересечения.
    const bounds = primitiveBounds(positive);
    expect(bounds.x).toBeCloseTo(4, 9);
    expect(bounds.y).toBeCloseTo(8 - 2 * Math.sqrt(0.8), 9);
    expect(bounds.x + bounds.w).toBeCloseTo(8 + 4 * Math.sqrt(0.2), 9);
    expect(bounds.y + bounds.h).toBeCloseTo(10, 9);
    // Концы — на эллипсе и на y=x: (8 ± 4/√5, 8 ± 2/√5).
    for (const arc of arcs) {
      for (const end of [arc.start, arc.end]) {
        const contact = arcPoint(arc, end);
        expect(contact.x).toBeCloseTo(contact.y, 9);
        const normalized =
          ((contact.x - 8) / 4) ** 2 + ((contact.y - 8) / 2) ** 2;
        expect(normalized).toBeCloseTo(1, 9);
      }
    }
    expectValidScene(result.scene);
  });
});

describe('split: касание, промах и вырожденные входы', () => {
  it('касание и промах не режут заполненный эллипс', () => {
    // y=5 — касание сверху; x=0 — мимо.
    expect(cut(FILLED, point(0, 5), point(16, 5))).toBeNull();
    expect(cut(FILLED, point(0, 0), point(0, 16))).toBeNull();
    expect(cut(FILLED, point(0, 12), point(16, 12))).toBeNull();
    // Совпавшие концы и NaN не задают прямую.
    expect(cut(FILLED, point(8, 8), point(8, 8))).toBeNull();
    expect(cut(FILLED, point(Number.NaN, 0), point(8, 16))).toBeNull();
    // Пустые ids.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(FILLED),
        [],
        point(0, 8),
        point(16, 8),
      ),
    ).toBeNull();
  });

  it('вход и сосед по группе не мутируются', () => {
    const source = sceneWith(FILLED, KEEPER);
    const before = JSON.stringify(source);
    const result = splitClosedPrimitivesByLine(
      source,
      [FILLED.id],
      point(0, 8),
      point(16, 8),
    )!;
    expect(result).not.toBeNull();
    expect(JSON.stringify(source)).toBe(before);
    expect(
      result.scene.primitives.find((primitive) => primitive.id === KEEPER.id),
    ).toEqual(KEEPER);
  });
});
