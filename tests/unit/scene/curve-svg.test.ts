import { describe, expect, it } from 'vitest';

import {
  arcPrimitiveToSvgD,
  contoursToSvgD,
  curveSegmentsToSvgD,
  pathPrimitiveToSvgD,
  toCurveContours,
  type CurveArc,
  type CurveSegment,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
} from '@/lib/scene';

/**
 * SVG-`d` ядра (`ops/curve/svg.ts`): L/C/A, `Z` у замкнутых, полный оборот
 * двумя полудугами (одной `A` его не задать), обращённые дуги с верными
 * флагами и поворот осей в градусах. Масштаб по умолчанию — 40 px/клетка.
 */

function arc(overrides: Partial<CurveArc> = {}): CurveArc {
  return {
    kind: 'A',
    cx: 5,
    cy: 5,
    rx: 2,
    ry: 2,
    rotation: 0,
    start: 0,
    end: Math.PI * 2,
    ...overrides,
  };
}

const line = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): CurveSegment => ({
  kind: 'L',
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

describe('curveSegmentsToSvgD: L/C и замыкание', () => {
  it('L и C — M + команды в пикселях; scale настраивается', () => {
    expect(
      curveSegmentsToSvgD([line(0, 0, 1, 0), line(1, 0, 1, 1)], false),
    ).toBe('M 0 0 L 40 0 L 40 40');
    expect(curveSegmentsToSvgD([line(0, 0, 1, 0)], false, 10)).toBe(
      'M 0 0 L 10 0',
    );
    const cubic: CurveSegment = {
      kind: 'C',
      p0: { x: 0, y: 0 },
      c1: { x: 0, y: 1 },
      c2: { x: 1, y: 1 },
      p3: { x: 1, y: 0 },
    };
    expect(curveSegmentsToSvgD([cubic], false)).toBe('M 0 0 C 0 40 40 40 40 0');
  });

  it('замкнутый контур сам добавляет замыкающую L и Z', () => {
    expect(
      curveSegmentsToSvgD(
        [line(0, 0, 2, 0), line(2, 0, 2, 2), line(2, 2, 0, 0)],
        true,
      ),
    ).toBe('M 0 0 L 80 0 L 80 80 L 0 0 Z');
    expect(curveSegmentsToSvgD([line(0, 0, 2, 0)], true)).toBe(
      'M 0 0 L 80 0 L 0 0 Z',
    );
  });
});

describe('contoursToSvgD: дуги A, обращённые дуги и полный оборот', () => {
  it('полный оборот — две полудуги A (одной A с совпавшими концами нет)', () => {
    expect(contoursToSvgD([{ closed: false, segments: [arc()] }])).toBe(
      'M 280 200 A 80 80 0 0 1 120 200 A 80 80 0 0 1 280 200',
    );
    // Замкнутый контур полного эллипса: конец пришёл в начало — без лишней L.
    expect(contoursToSvgD([{ closed: true, segments: [arc()] }])).toBe(
      'M 280 200 A 80 80 0 0 1 120 200 A 80 80 0 0 1 280 200 Z',
    );
  });

  it('обращённая дуга: sweep-флаг 0, largeArc по длине обхода', () => {
    // start 0 → end −π/2: четверть назад, малая дуга.
    expect(
      contoursToSvgD([
        { closed: false, segments: [arc({ end: -Math.PI / 2 })] },
      ]),
    ).toBe('M 280 200 A 80 80 0 0 0 200 120');
    // start 0 → end −3π/2: большая дуга назад, largeArc=1, sweep=0.
    expect(
      contoursToSvgD([
        { closed: false, segments: [arc({ end: (-3 * Math.PI) / 2 })] },
      ]),
    ).toBe('M 280 200 A 80 80 0 1 0 200 280');
  });

  it('поворот осей в градусах и полуоси — в пикселях', () => {
    const rotated = arc({
      rx: 2,
      ry: 1,
      rotation: Math.PI / 4,
      start: 0,
      end: Math.PI,
    });
    expect(contoursToSvgD([{ closed: false, segments: [rotated] }])).toBe(
      'M 256.57 256.57 A 80 40 45 0 1 143.43 143.43',
    );
  });

  it('эллипс-фигура из адаптера рисуется двумя ровными полудугами', () => {
    const ellipse = toCurveContours({
      id: 'sp_0000000001',
      kind: 'ellipse',
      role: 'floor',
      opacity: 1,
      cx: 5,
      cy: 5,
      rx: 2,
      ry: 2,
    });
    expect(contoursToSvgD(ellipse)).toBe(
      'M 280 200 A 80 80 0 0 1 120 200 A 80 80 0 0 1 280 200 Z',
    );
  });
});

describe('arcPrimitiveToSvgD и pathPrimitiveToSvgD', () => {
  const base: SceneArcPrimitive = {
    id: 'sp_ARC0000001',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 5,
    cy: 5,
    rx: 2,
    ry: 2,
    start: 0,
    end: 180,
    closed: false,
  };

  it('arc open/closed: дуга, а у замкнутой — хорда L и Z', () => {
    expect(arcPrimitiveToSvgD(base)).toBe('M 280 200 A 80 80 0 0 1 120 200');
    expect(arcPrimitiveToSvgD({ ...base, closed: true })).toBe(
      'M 280 200 A 80 80 0 0 1 120 200 L 280 200 Z',
    );
  });

  it('arc со sweep > 180° получает largeArc=1', () => {
    expect(arcPrimitiveToSvgD({ ...base, start: 0, end: 270 })).toBe(
      'M 280 200 A 80 80 0 1 1 200 120',
    );
  });

  it('path с A и фильтром контуров closed/open', () => {
    const primitive: ScenePathPrimitive = {
      id: 'sp_PATH000001',
      kind: 'path',
      role: 'water',
      opacity: 1,
      fillRule: 'evenodd',
      contours: [
        {
          closed: true,
          start: { x: 0, y: 0 },
          segments: [
            { type: 'L', x: 4, y: 0 },
            {
              type: 'A',
              rx: 2,
              ry: 2,
              rotation: 0,
              largeArc: false,
              sweep: true,
              x: 4,
              y: 4,
            },
            { type: 'L', x: 0, y: 4 },
          ],
        },
        {
          closed: false,
          start: { x: 6, y: 0 },
          segments: [{ type: 'L', x: 8, y: 2 }],
        },
      ],
    };
    expect(pathPrimitiveToSvgD(primitive)).toBe(
      'M 0 0 L 160 0 A 80 80 0 0 1 160 160 L 0 160 L 0 0 Z M 240 0 L 320 80',
    );
    expect(pathPrimitiveToSvgD(primitive, 'closed')).toBe(
      'M 0 0 L 160 0 A 80 80 0 0 1 160 160 L 0 160 L 0 0 Z',
    );
    expect(pathPrimitiveToSvgD(primitive, 'open')).toBe('M 240 0 L 320 80');
  });
});
