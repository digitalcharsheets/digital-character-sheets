import { describe, expect, it } from 'vitest';

import {
  arcPointAtAngle,
  arcSweep,
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  svgArcCenter,
} from '@/lib/scene';

import {
  pt,
  testArc,
  withPrimitives,
} from '@tests/support/curve-validation-shapes';

/**
 * Схема v7: параметрическая дуга `arc` — строгий разбор (углы в градусах,
 * `0 ≤ start < 360`, `start < end < start + 360`, полный эллипс в сетке,
 * `width` только у открытой) и SVG-перевод дуги в центр (`svgArcCenter`,
 * F.6.5/F.6.6), которым проверяется габарит полного эллипса A-сегмента.
 */

describe('строгий v7: arc', () => {
  it('принимает open/closed arc с дробными off-grid полями', () => {
    const fields = {
      cx: 8.25,
      cy: 8.1,
      rx: 3.3,
      ry: 2.7,
      start: 12.5,
      end: 190.25,
      width: 0.35,
      dash: true,
    };
    const openArc = parseSceneValue(
      withPrimitives(testArc({ ...fields, extra: 'drop-me' })),
      null,
      true,
    );
    // Точное равенство: неизвестное поле отброшено, дроби сохранены как есть.
    expect(openArc.primitives[0]).toEqual(testArc(fields));
    expect(openArc.v).toBe(SCENE_SCHEMA_VERSION);
    const closedArc = parseSceneValue(
      withPrimitives(
        testArc({ closed: true, role: 'floor', extra: 'drop-me' }),
      ),
      null,
      true,
    );
    expect(closedArc.primitives[0]).toEqual(
      testArc({ closed: true, role: 'floor' }),
    );
  });

  it('принимает полный эллипс впритык к границам сетки', () => {
    for (const atCorner of [
      { cx: 3, cy: 3 },
      { cx: 21, cy: 13 },
    ]) {
      expect(() =>
        parseSceneValue(
          withPrimitives(
            testArc({ ...atCorner, rx: 3, ry: 3, start: 0, end: 359 }),
          ),
          null,
          true,
        ),
      ).not.toThrow();
    }
  });

  it.each([
    ['rx = 0', { rx: 0 }, 'arc.rx must be > 0'],
    ['ry < 0', { ry: -1 }, 'arc.ry must be > 0'],
    ['start < 0', { start: -1 }, 'arc.start must be 0…360'],
    ['start = 360', { start: 360, end: 400 }, 'arc.start must be 0…360'],
    ['end < start', { start: 180, end: 90 }, 'arc.end must be greater than'],
    ['end = start', { start: 90, end: 90 }, 'arc.end must be greater than'],
    ['sweep = 360', { start: 0, end: 360 }, 'arc.end must be less than'],
    ['sweep > 360', { start: 350, end: 710 }, 'arc.end must be less than'],
    ['closed не boolean', { closed: 'yes' }, 'arc.closed must be a boolean'],
    ['нет closed', { closed: undefined }, 'arc.closed must be a boolean'],
    [
      'width у closed < 0.1',
      { closed: true, width: 0.05 },
      'arc.width must be 0.1…2',
    ],
    [
      'width у closed > 2',
      { closed: true, width: 3 },
      'arc.width must be 0.1…2',
    ],
    ['width < 0.1', { width: 0.05 }, 'arc.width must be 0.1…2'],
    ['width > 2', { width: 2.5 }, 'arc.width must be 0.1…2'],
    ['cx NaN', { cx: Number.NaN }, 'arc.cx must be a finite number'],
    ['ry Infinity', { ry: Infinity }, 'arc.ry must be a finite number'],
    ['points', { points: [pt(1, 1)] }, 'arc.points is not supported'],
    ['holes', { holes: [] }, 'arc.holes is not supported'],
    [
      'эллипс вне сетки по x',
      { cx: 20, rx: 5 },
      'arc full ellipse must be inside',
    ],
    [
      'эллипс вне сетки по y',
      { cy: 8, ry: 9 },
      'arc full ellipse must be inside',
    ],
  ])('отклоняет arc: %s', (_name, change, message) => {
    expect(() =>
      parseSceneValue(withPrimitives(testArc(change)), null, true),
    ).toThrow(message);
  });

  it('с v11 width допустим и у замкнутой дуги: 0.1…2, сохраняется', () => {
    for (const width of [0.1, 0.4, 2]) {
      const parsed = parseSceneValue(
        withPrimitives(testArc({ closed: true, width })),
        null,
        true,
      );
      expect(parsed.primitives[0]).toMatchObject({
        kind: 'arc',
        closed: true,
        width,
      });
    }
  });
});

describe('svgArcCenter: SVG F.6.5/F.6.6', () => {
  it('полукруг: центр, радиусы и sweep π', () => {
    const semicircle = svgArcCenter(
      pt(10, 4),
      3,
      3,
      0,
      false,
      true,
      pt(10, 10),
    )!;
    expect(semicircle).toMatchObject({ cx: 10, cy: 7, rx: 3, ry: 3 });
    expect(arcSweep(semicircle)).toBeCloseTo(Math.PI, 9);
    const start = arcPointAtAngle(semicircle, semicircle.start);
    expect(start.x).toBeCloseTo(10, 9);
    expect(start.y).toBeCloseTo(4, 9);
    const end = arcPointAtAngle(semicircle, semicircle.end);
    expect(end.x).toBeCloseTo(10, 9);
    expect(end.y).toBeCloseTo(10, 9);
  });

  it('largeArc/sweep выбирают нужную из двух дуг', () => {
    const start = pt(13, 7);
    const end = pt(10, 10);
    const small = svgArcCenter(start, 3, 3, 0, false, true, end)!;
    expect(small).toMatchObject({ cx: 10, cy: 7 });
    expect(arcSweep(small)).toBeCloseTo(Math.PI / 2, 9);
    const large = svgArcCenter(start, 3, 3, 0, true, true, end)!;
    expect(large).toMatchObject({ cx: 13, cy: 10 });
    expect(arcSweep(large)).toBeCloseTo((3 * Math.PI) / 2, 9);
    for (const arc of [small, large]) {
      const from = arcPointAtAngle(arc, arc.start);
      const to = arcPointAtAngle(arc, arc.end);
      expect(from.x).toBeCloseTo(start.x, 9);
      expect(from.y).toBeCloseTo(start.y, 9);
      expect(to.x).toBeCloseTo(end.x, 9);
      expect(to.y).toBeCloseTo(end.y, 9);
    }
  });

  it('малые радиусы масштабируются вверх, вырожденные дуги дают null', () => {
    const scaled = svgArcCenter(pt(10, 7), 1, 1, 0, false, true, pt(13, 7))!;
    expect(scaled.rx).toBeCloseTo(1.5, 9);
    expect(scaled.ry).toBeCloseTo(1.5, 9);
    expect(scaled.cx).toBeCloseTo(11.5, 9);
    expect(scaled.cy).toBeCloseTo(7, 9);
    expect(arcSweep(scaled)).toBeCloseTo(Math.PI, 9);
    expect(svgArcCenter(pt(1, 1), 2, 2, 0, false, true, pt(1, 1))).toBeNull();
    expect(svgArcCenter(pt(1, 1), 0, 2, 0, false, true, pt(4, 1))).toBeNull();
  });
});
