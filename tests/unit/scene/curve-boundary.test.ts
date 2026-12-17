import { describe, expect, it } from 'vitest';

import {
  classifyBoundary,
  CurveGeometryError,
  curveLoopSignedArea,
  pointInRegion,
  segmentEnd,
  segmentStart,
  splitContours,
  splitOperandPair,
  splitPiecesByLine,
  type BoundaryPiece,
} from '@/lib/scene';

import {
  bowtie,
  circle,
  expectClose,
  rect,
} from '@tests/support/curve-test-shapes';

/**
 * boundary.ts напрямую: разбиение сегментов в узлах (пересечения, касания,
 * самопересечения), классификация кусков пробой по обе стороны и разрез
 * кусков прямой с событиями вдоль неё. Проверяется и то, что наружу не
 * летят исключения: ожидаемые сбои возвращаются как CurveFailure.
 */

// ─── boundary.ts напрямую ───────────────────────────────────────────────────

describe('boundary: разбиение в узлах', () => {
  it('splitContours: самопересечение и пересечения контуров дают узлы', () => {
    const bowtiePieces = splitContours(bowtie().contours);
    // Две диагонали бабочки пересекаются в (2,2): 4 ребра → 6 кусков.
    expect(bowtiePieces).toHaveLength(6);
    expect([...new Set(bowtiePieces.map((piece) => piece.kind))]).toEqual([
      'L',
    ]);
    const bowtieEnds = bowtiePieces.flatMap((piece) => [
      segmentStart(piece),
      segmentEnd(piece),
    ]);
    expect(
      bowtieEnds.some((point) => Math.hypot(point.x - 2, point.y - 2) <= 1e-6),
    ).toBe(true);

    // Две окружности пересекаются в (3,±4): 4 дуги → 8 кусков, тип A сохранён.
    const circles = [...circle(0, 0, 5).contours, ...circle(6, 0, 5).contours];
    const circlePieces = splitContours(circles);
    expect(circlePieces).toHaveLength(8);
    expect(circlePieces.every((piece) => piece.kind === 'A')).toBe(true);
    const circleEnds = circlePieces.flatMap((piece) => [
      segmentStart(piece),
      segmentEnd(piece),
    ]);
    for (const target of [
      { x: 3, y: 4 },
      { x: 3, y: -4 },
    ]) {
      expect(
        circleEnds.some(
          (point) => Math.hypot(point.x - target.x, point.y - target.y) <= 1e-6,
        ),
        `точка ${target.x},${target.y}`,
      ).toBe(true);
    }
  });

  it('splitOperandPair: пересечения внутри операнда и между операндами', () => {
    const pair = splitOperandPair(
      circle(0, 0, 5).contours,
      circle(6, 0, 5).contours,
    );
    expect(pair.a).toHaveLength(4);
    expect(pair.b).toHaveLength(4);
    expect([...pair.a, ...pair.b].every((piece) => piece.kind === 'A')).toBe(
      true,
    );

    const self = splitOperandPair(bowtie().contours, []);
    expect(self.a).toHaveLength(6);
    expect(self.b).toEqual([]);
  });
});

describe('boundary: классификация и прямая', () => {
  const disk = circle(0, 0, 4);
  const arcs = disk.contours[0].segments;

  it('classifyBoundary: «интерьер слева», дедупликация и отказы', () => {
    const pieces: BoundaryPiece[] = [
      ...arcs.map((segment) => ({ segment, operand: 0 as const })),
      ...arcs.map((segment) => ({ segment, operand: 1 as const })), // дубликаты
    ];
    const result = classifyBoundary(pieces, (point) =>
      pointInRegion(point, disk),
    );
    if (!result.ok) throw new Error(result.reason);
    expect(result.boundary).toHaveLength(2); // дубликат отброшен
    // Внешняя петля «интерьер слева»: signed area отрицательна (−πR²).
    expectClose(curveLoopSignedArea(result.boundary), -16 * Math.PI, 1e-6);

    expect(classifyBoundary(pieces, () => false)).toEqual({
      ok: true,
      boundary: [],
    });
    const ambiguous = classifyBoundary(pieces, () => {
      throw new CurveGeometryError('ambiguous', 'тест');
    });
    expect(ambiguous).toMatchObject({ ok: false, reason: 'ambiguous' });
    const broken = classifyBoundary(pieces, () => {
      throw new Error('бум');
    });
    expect(broken).toMatchObject({ ok: false, reason: 'exception' });
  });

  it('splitPiecesByLine: режет куски и отдаёт нормированные параметры событий', () => {
    const square = rect(0, 0, 4, 4).contours[0].segments;

    // x=2: верх и низ режутся пополам, бока целы; события (2,0) и (2,4).
    const vertical = splitPiecesByLine(square, { x: 2, y: -1 }, { x: 2, y: 3 });
    expect(vertical.pieces).toHaveLength(6);
    expect(vertical.lineParams).toHaveLength(2);
    expectClose(vertical.lineParams[0], 0.25, 1e-9);
    expectClose(vertical.lineParams[1], 1.25, 1e-9);

    // Прямая вдоль верхнего ребра: куски не режутся, события — концы ребра.
    const alongEdge = splitPiecesByLine(square, { x: 0, y: 0 }, { x: 4, y: 0 });
    expect(alongEdge.pieces).toHaveLength(4);
    expect(alongEdge.lineParams).toHaveLength(2);
    expectClose(alongEdge.lineParams[0], 0, 1e-9);
    expectClose(alongEdge.lineParams[1], 1, 1e-9);

    // Прямая через угол (0,0) и (2,4): нижнее ребро режется, событие-угол есть.
    const throughCorner = splitPiecesByLine(
      square,
      { x: 0, y: 0 },
      { x: 1, y: 2 },
    );
    expect(throughCorner.pieces).toHaveLength(5);
    expect(throughCorner.lineParams).toHaveLength(2);
    expectClose(throughCorner.lineParams[0], 0, 1e-9);
    expectClose(throughCorner.lineParams[1], 2, 1e-9);
  });
});
