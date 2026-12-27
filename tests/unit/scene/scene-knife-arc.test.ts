import { describe, expect, it } from 'vitest';

import {
  primitiveBounds,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
  type ScenePathSegment,
} from '@/lib/scene';

import {
  arcPrimitive,
  circlePath,
  createdArcs,
  createdPaths,
  createdShapes,
  expectValidScene,
  pathSegments,
  point,
  splitWallAt as splitWall,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: ARC WALLS AND CLOSED ARC ──────────────────────
 * Дуги под ножом. Стена-`arc` (открытая/закрытая) режется на точные
 * открытые дуги; если в куске остаётся хорда, кусок становится открытым
 * `path` с A/L. Замкнутая `arc`-заливка (дуга + хорда) режется ядром на
 * замкнутые `path` со строгими A; край разреза — прямой L. Концы точные
 * (off-grid), касание и прямая вдоль хорды — no-op. Вырожденные дуги
 * остаются дугами, а не 32-угольником.
 */

const WALL = 'wall' as const;

function typesOf(segments: readonly ScenePathSegment[]): string[] {
  return segments.map((segment) => segment.type);
}

describe('split: дуги-стены (arc)', () => {
  // Верхняя полудуга вокруг (8,8): от (11,8) через (8,5) к (5,8).
  const TOP_ARC = arcPrimitive('sp_0000000010', {
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 3,
    start: 180,
    end: 360,
  });

  it('открытая arc-стена режется на две точные открытые дуги', () => {
    const wall = {
      ...TOP_ARC,
      label: 'Арка',
      opacity: 0.8,
      width: 0.4,
    };
    const result = splitWall(wall, point(8, 0), point(8, 16))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    // x=8: положительная сторона (слева) первая; обе части — открытые arc.
    expect(arcs[0]).toMatchObject({
      kind: 'arc',
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 180,
      end: 270,
      closed: false,
      width: 0.4,
      opacity: 0.8,
      label: 'Арка',
    });
    expect(arcs[1]).toMatchObject({
      start: 270,
      end: 360,
      closed: false,
      width: 0.4,
    });
    expect(arcs[1].label).toBeUndefined();
    expectValidScene(result.scene);
  });

  it('открытая arc-стена: 3 куска от двух пересечений, подпись у среднего', () => {
    // Нижняя полудуга 0..180; прямая y=9 пересекает её дважды.
    const bottom = arcPrimitive(
      'sp_0000000011',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 0, end: 180 },
      { width: 0.3, label: 'Арка' },
    );
    const result = splitWall(bottom, point(0, 9), point(16, 9))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(3);
    const delta = (Math.asin(1 / 3) * 180) / Math.PI;
    const expected = [
      { start: 0, end: delta },
      { start: delta, end: 180 - delta },
      { start: 180 - delta, end: 180 },
    ];
    for (let index = 0; index < expected.length; index += 1) {
      expect(arcs[index].start).toBeCloseTo(expected[index].start, 9);
      expect(arcs[index].end).toBeCloseTo(expected[index].end, 9);
      expect(arcs[index].closed).toBe(false);
      expect(arcs[index].width).toBe(0.3);
    }
    // Средний кусок длиннее — подпись у него; концы точные (off-grid).
    expect(arcs[1].label).toBe('Арка');
    expect(arcs[0].label).toBeUndefined();
    expect(arcs[2].label).toBeUndefined();
    const contact = 8 + 3 * Math.sqrt(8 / 9);
    // Точка конца первого куска: (contact, 9), не на сетке 0.5.
    const firstArcPoint = {
      x: 3 * Math.cos((delta * Math.PI) / 180) + 8,
      y: 3 * Math.sin((delta * Math.PI) / 180) + 8,
    };
    expect(firstArcPoint.x).toBeCloseTo(contact, 9);
    expect(firstArcPoint.y).toBeCloseTo(9, 9);
    expect(Number.isInteger(firstArcPoint.x * 2)).toBe(false);
    expectValidScene(result.scene);
  });

  it('закрытая arc-стена: кусок с хордой становится path, чистая дуга — arc', () => {
    // Верхняя полудуга + хорда y=8; прямая y=6 срезает верхушку.
    const closed = arcPrimitive(
      'sp_0000000012',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, wallMode: 'line', label: 'Свод' },
    );
    const result = splitWall(closed, point(4, 6), point(12, 6))!;
    const created = createdShapes(result);
    expect(created).toHaveLength(2);
    // Положительная сторона (y>6) — кусок с хордой и двумя дугами — первая.
    const [withChord, cap] = created;
    expect(withChord.kind).toBe('path');
    expect(cap.kind).toBe('arc');
    const chordPart = withChord as ScenePathPrimitive;
    expect(chordPart.contours).toHaveLength(1);
    expect(chordPart.contours[0].closed).toBe(false);
    expect(chordPart.width).toBe(0.24);
    expect(chordPart.label).toBe('Свод');
    const types = pathSegments(chordPart).map((segment) => segment.type);
    expect(types).toEqual(['A', 'L', 'A']);
    const arcCap = cap as SceneArcPrimitive;
    expect(arcCap.closed).toBe(false);
    expect(arcCap.width).toBe(0.24);
    expect(arcCap.label).toBeUndefined();
    const delta = (Math.asin(2 / 3) * 180) / Math.PI;
    expect(arcCap.start).toBeCloseTo(180 + delta, 9);
    expect(arcCap.end).toBeCloseTo(360 - delta, 9);
    expectValidScene(result.scene);
  });

  it('закрытая arc-стена: вертикальный разрез даёт два path с дугой и хордой', () => {
    const closed = arcPrimitive(
      'sp_0000000013',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, wallMode: 'line' },
    );
    const result = splitWall(closed, point(8, 0), point(8, 16))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(false);
      expect(pathSegments(part).length).toBe(2);
    }
    // Положительная сторона x<8 первая: хорда от середины (8,8) к (5,8),
    // затем дуга 180..270 к (8,5).
    const first = parts[0];
    expect(first.contours[0].start.x).toBeCloseTo(8, 9);
    expect(first.contours[0].start.y).toBeCloseTo(8, 9);
    expect(pathSegments(first).map((segment) => segment.type)).toEqual([
      'L',
      'A',
    ]);
    const [firstLine, firstArc] = pathSegments(first);
    expect(firstLine.type).toBe('L');
    if (firstLine.type === 'L') {
      expect(firstLine.x).toBeCloseTo(5, 9);
      expect(firstLine.y).toBeCloseTo(8, 9);
    }
    expect(firstArc.type).toBe('A');
    if (firstArc.type === 'A') {
      expect(firstArc.x).toBeCloseTo(8, 9);
      expect(firstArc.y).toBeCloseTo(5, 9);
    }
    // Вторая (отрицательная) половина: дуга 270..360 и хорда до (8,8).
    expect(pathSegments(parts[1]).map((segment) => segment.type)).toEqual([
      'A',
      'L',
    ]);
    expectValidScene(result.scene);
  });
});

describe('split: path-стена с дугами A', () => {
  it('замкнутый path-круг-стена режется на открытые path с A (не на arc)', () => {
    const circleWall = {
      ...circlePath('sp_0000000014', 8, 8, 3, {
        role: WALL,
        label: 'Кольцо',
        width: 0.3,
      }),
    };
    const result = splitWall(circleWall, point(8, 0), point(8, 16))!;
    const created = createdShapes(result);
    expect(created).toHaveLength(2);
    expect(created.every((primitive) => primitive.kind === 'path')).toBe(true);
    const parts = createdPaths(result);
    for (const part of parts) {
      expect(part.contours[0].closed).toBe(false);
      expect(part.width).toBe(0.3);
      expect(part.role).toBe(WALL);
      // Шов исходного круга остаётся на дуге: каждая половина — две
      // строгие дуги A, а не `arc` и не 32-угольник.
      const segments = pathSegments(part);
      expect(segments).toHaveLength(2);
      expect(segments.every((segment) => segment.type === 'A')).toBe(true);
    }
    // Равные половины — подпись у первой; левая (положительная) первая.
    expect(parts[0].label).toBe('Кольцо');
    expect(parts[1].label).toBeUndefined();
    const leftBounds = primitiveBounds(parts[0]);
    expect(leftBounds.x).toBeCloseTo(5, 9);
    expect(leftBounds.x + leftBounds.w).toBeCloseTo(8, 9);
    expect(leftBounds.y).toBeCloseTo(5, 9);
    expect(leftBounds.y + leftBounds.h).toBeCloseTo(11, 9);
    expect(createdArcs(result)).toHaveLength(0);
    expectValidScene(result.scene);
  });
});

describe('split: closed arc (дуга + хорда)', () => {
  // Верхняя полудуга вокруг (8,8) + хорда y=8; заливка.
  const DOME = arcPrimitive(
    'sp_0000000028',
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { closed: true, role: 'water', label: 'Купол', opacity: 0.8 },
  );

  it('вертикальный разрез: две закрытые path с A и L (строгие дуги)', () => {
    const result = splitWall(DOME, point(8, 0), point(8, 16))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    // Положительная сторона x<8 первая: дуга 180..270 к (8,5), затем
    // хорда к (8,8) и прямой край разреза к (8,5).
    const [left, right] = parts;
    expect(left.contours).toHaveLength(1);
    expect(left.contours[0].closed).toBe(true);
    expect(left.label).toBe('Купол');
    expect(typesOf(pathSegments(left))).toEqual(['A', 'L', 'L']);
    expect(typesOf(pathSegments(right))).toEqual(['A', 'L', 'L']);
    expect(left.contours[0].start.x).toBeCloseTo(8, 9);
    expect(left.contours[0].start.y).toBeCloseTo(5, 9);
    const [arc, chord, cutLine] = pathSegments(left);
    expect(arc.type).toBe('A');
    if (arc.type === 'A') {
      expect(arc.x).toBeCloseTo(5, 9);
      expect(arc.y).toBeCloseTo(8, 9);
      expect(arc.rx).toBe(3);
      expect(arc.ry).toBe(3);
    }
    expect(chord.type).toBe('L');
    if (chord.type === 'L') {
      expect(chord.x).toBeCloseTo(8, 9);
      expect(chord.y).toBeCloseTo(8, 9);
    }
    expect(cutLine.type).toBe('L');
    if (cutLine.type === 'L') {
      expect(cutLine.x).toBeCloseTo(8, 9);
      expect(cutLine.y).toBeCloseTo(5, 9);
    }
    for (const part of parts) {
      expect(part.kind).toBe('path');
      expect(part.role).toBe('water');
      expect(part.opacity).toBe(0.8);
      expect(part).not.toHaveProperty('width');
    }
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'arc'),
    ).toBe(false);
    expectValidScene(result.scene);
  });

  it('внецентровый разрез: положительная часть с хордой первая, подпись у неё', () => {
    const result = splitWall(DOME, point(0, 7), point(16, 7))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    const [lower, cap] = parts;
    // Верхушка (y<7) по площади больше нижней полосы — подпись у неё.
    expect(cap.label).toBe('Купол');
    expect(lower.label).toBeUndefined();
    // Нижняя (положительная) часть: дуга + хорда + дуга + прямой край.
    expect(typesOf(pathSegments(lower))).toEqual(['A', 'L', 'A', 'L']);
    // Верхушка: дуга + прямой край.
    expect(typesOf(pathSegments(cap))).toEqual(['A', 'L']);
    const capArc = pathSegments(cap)[0];
    expect(capArc.type).toBe('A');
    if (capArc.type === 'A') {
      // Концы верхушки — точные точки на прямой y=7 (off-grid).
      expect(capArc.y).toBeCloseTo(7, 9);
      expect(capArc.x).toBeCloseTo(8 - 3 * Math.sqrt(8 / 9), 9);
      expect(capArc.largeArc).toBe(false);
    }
    expect(cap.contours[0].start.y).toBeCloseTo(7, 9);
    expect(cap.contours[0].start.x).toBeCloseTo(8 + 3 * Math.sqrt(8 / 9), 9);
    // Габариты верхушки: y от 5 до 7, x от 5.1716 до 10.8284.
    const xs = [
      cap.contours[0].start.x,
      ...pathSegments(cap).map((segment) => segment.x),
    ];
    expect(Math.min(...xs)).toBeCloseTo(8 - 3 * Math.sqrt(8 / 9), 9);
    expect(Math.max(...xs)).toBeCloseTo(8 + 3 * Math.sqrt(8 / 9), 9);
    expectValidScene(result.scene);
  });

  it('касание и прямая вдоль хорды не режут closed arc', () => {
    // y=5 — касание верхушки; y=8 — вдоль хорды; мимо.
    expect(splitWall(DOME, point(0, 5), point(16, 5))).toBeNull();
    expect(splitWall(DOME, point(3, 8), point(13, 8))).toBeNull();
    expect(splitWall(DOME, point(0, 0), point(0, 16))).toBeNull();
    expect(splitWall(DOME, point(8, 7), point(8, 7))).toBeNull();
  });

  it('закрытая arc-стена в Split даёт открытые части (без заливки)', () => {
    const wallArc = {
      ...DOME,
      id: 'sp_0000000029',
      role: WALL,
      wallMode: 'line' as const,
      label: 'Свод',
    };
    const result = splitWall(wallArc, point(8, 0), point(8, 16))!;
    const created = result.scene.primitives.filter((primitive) =>
      result.createdIds.includes(primitive.id),
    );
    expect(created).toHaveLength(2);
    for (const part of created) {
      expect(part.kind).toBe('path');
      if (part.kind === 'path') {
        expect(part.contours[0].closed).toBe(false);
        expect(part.width).toBe(0.24);
        expect(part.role).toBe(WALL);
      }
    }
    expectValidScene(result.scene);
  });
});
