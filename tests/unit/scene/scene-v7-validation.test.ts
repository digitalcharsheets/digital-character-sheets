import { describe, expect, it } from 'vitest';

import {
  parseScenePatch,
  parseSceneValue,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  arcSeg,
  closedContour,
  cubic,
  line,
  openContour,
  PATH_ID,
  pt,
  testArc,
  testPath,
  testPathWith,
  v6Path,
  withPrimitives,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Схема v11: строгий разбор контурного `path` (L/C/A, поле v7) и PATCH.
 * Точная геометрия: дроби/off-grid, `fillRule: 'evenodd'`, контуры 1…32,
 * сегменты суммарно 1…256, нулевые L/A и v6-форма запрещены; `width`
 * допустим у любого пути. Дуга `arc`, миграция v6/v5/v7/v8, `matrix` и
 * бюджет — в соседних `scene-v8-*.test.ts` и `scene-v7-*.test.ts`.
 */

describe('строгий v11: path', () => {
  it('принимает контуры L/C/A с дробными координатами и width', () => {
    const rich = testPath({
      width: 0.35,
      extra: 'drop-me',
      contours: [
        {
          closed: true,
          start: pt(4.25, 4.1),
          extra: 'drop-me',
          segments: [
            {
              ...arcSeg({ rx: 2.9, ry: 2.9, x: 10.05, y: 4.1 }),
              extra: 'drop',
            },
            line(4.25, 4.1),
            cubic(-1.5, 3, 25, 4.5, 4.5, 6),
          ],
        },
        openContour([line(3.25, 3.75)], pt(2, 2)),
      ],
    });
    const primitive = parseSceneValue(withPrimitives(rich), null, true)
      .primitives[0] as ScenePathPrimitive;
    expect(primitive).toMatchObject({
      id: PATH_ID,
      kind: 'path',
      fillRule: 'evenodd',
      width: 0.35,
    });
    expect(primitive).not.toHaveProperty('extra');
    expect(primitive.contours).toHaveLength(2);
    expect(primitive.contours[0].start).toEqual(pt(4.25, 4.1));
    expect(primitive.contours[0].segments[0]).toEqual(
      arcSeg({ rx: 2.9, ry: 2.9, x: 10.05, y: 4.1 }),
    );
    // C-контрольные выходят за сетку в пределах ±2·max(cols, rows) = ±48.
    expect(primitive.contours[0].segments[2]).toMatchObject({
      c1x: -1.5,
      c2x: 25,
    });
    expect(primitive.contours[0]).not.toHaveProperty('extra');
    expect(primitive.contours[0].segments[0]).not.toHaveProperty('extra');
  });

  it('принимает повёрнутый A, неявное замыкание и width у закрытого path', () => {
    const rotated = testPathWith(
      openContour(
        [arcSeg({ rx: 6, ry: 2, rotation: 90, x: 14, y: 8 })],
        pt(10, 8),
      ),
    );
    expect(() =>
      parseSceneValue(withPrimitives(rotated), null, true),
    ).not.toThrow();
    const implicit = testPathWith(
      closedContour([line(8.75, 1.25), line(8.75, 6.5)], pt(1.25, 1.25)),
      { width: 1.25 },
    );
    const parsed = parseSceneValue(withPrimitives(implicit), null, true);
    expect(parsed.primitives[0]).toMatchObject({ kind: 'path', width: 1.25 });
    expect(
      (parsed.primitives[0] as ScenePathPrimitive).contours[0].closed,
    ).toBe(true);
  });

  it('принимает C-контрольные на самой границе запаса', () => {
    const boundary = testPathWith(openContour([cubic(-48, -48, 72, 64, 4, 4)]));
    expect(() =>
      parseSceneValue(withPrimitives(boundary), null, true),
    ).not.toThrow();
  });

  it('принимает концы на самой границе сетки (0 и cols/rows)', () => {
    const edge = testPathWith(
      openContour([line(24, 16), line(0, 16)], pt(0, 0)),
    );
    const parsed = parseSceneValue(withPrimitives(edge), null, true);
    expect(
      (parsed.primitives[0] as ScenePathPrimitive).contours[0].segments,
    ).toHaveLength(2);
  });

  const v6Shape = {
    id: PATH_ID,
    kind: 'path',
    role: 'wall',
    points: [pt(1, 1), pt(4, 1)],
    closed: false,
  };
  it.each([
    ['v6-форма', v6Shape, 'v6 path form'],
    [
      'верхнеуровневый closed',
      testPath({ closed: true }),
      'not supported in v11',
    ],
    ['holes', testPath({ holes: [] }), 'path.holes is not supported in v11'],
    ['points', testPath({ points: [] }), 'path.points is not supported in v11'],
    ['fillRule отсутствует', testPath({ fillRule: undefined }), 'fillRule'],
    ['fillRule nonzero', testPath({ fillRule: 'nonzero' }), 'fillRule'],
    ['contours не массив', testPath({ contours: 'oops' }), 'must be an array'],
    [
      'пустые contours',
      testPath({ contours: [] }),
      'path.contours must be 1…32',
    ],
    [
      '33 контура',
      testPath({
        contours: Array.from({ length: 33 }, () => openContour([line(2, 2)])),
      }),
      'path.contours must be 1…32',
    ],
    [
      '>256 сегментов',
      testPathWith(
        openContour(
          Array.from({ length: 257 }, (_, i) =>
            line((i % 23) + 1, Math.floor(i / 23)),
          ),
        ),
      ),
      'at most 256 segments',
    ],
    [
      'замкнутый из одного сегмента',
      testPathWith(closedContour([line(2, 2)])),
      'closed contour must have at least 2 segments',
    ],
    [
      'пустые segments',
      testPathWith(openContour([])),
      'segments must not be empty',
    ],
    [
      'нулевой L',
      testPathWith(openContour([line(1, 1)])),
      'zero-length L segment',
    ],
    [
      'L вне сетки',
      testPathWith(openContour([line(25, 1)])),
      'must be inside 0…24',
    ],
    [
      'L вне сетки по y',
      testPathWith(openContour([line(2, 17)])),
      'must be inside 0…16',
    ],
    [
      'start вне сетки',
      testPathWith(openContour([line(2, 2)], pt(-1, 1))),
      'start.x must be inside 0…24',
    ],
    [
      'C-контроль за запасом по x',
      testPathWith(openContour([cubic(-49, 1, 2, 1, 2, 2)])),
      'c1x must be inside -48…72',
    ],
    [
      'C-контроль за запасом по y',
      testPathWith(openContour([cubic(2, 65, 2, 1, 2, 2)])),
      'c1y must be inside -48…64',
    ],
    [
      'неизвестный тип сегмента',
      testPathWith(openContour([{ type: 'Z', x: 2, y: 2 }])),
      'type must be L, C or A',
    ],
    [
      'A: rx = 0',
      testPathWith(
        openContour([arcSeg({ rx: 0, ry: 2, x: 6, y: 1 })], pt(2, 1)),
      ),
      '.rx must be > 0',
    ],
    [
      'A: rotation NaN',
      testPathWith(
        openContour(
          [arcSeg({ rx: 2, ry: 2, rotation: NaN, x: 6, y: 1 })],
          pt(2, 1),
        ),
      ),
      'rotation must be a finite number',
    ],
    [
      'A: largeArc не boolean',
      testPathWith(
        openContour(
          [{ ...arcSeg({ rx: 2, ry: 2, x: 6, y: 1 }), largeArc: 'no' }],
          pt(2, 1),
        ),
      ),
      'largeArc must be a boolean',
    ],
    [
      'A: конец = предыдущей точке',
      testPathWith(
        openContour([arcSeg({ rx: 2, ry: 2, x: 2, y: 1 })], pt(2, 1)),
      ),
      'arc endpoint must differ from the previous point',
    ],
    [
      'A: конец вне сетки',
      testPathWith(
        openContour([arcSeg({ rx: 2, ry: 2, x: 25, y: 1 })], pt(2, 1)),
      ),
      'x must be inside 0…24',
    ],
    [
      'A: полный эллипс вне сетки',
      testPathWith(
        openContour([arcSeg({ rx: 13, ry: 2, x: 6, y: 1 })], pt(4, 1)),
      ),
      'full ellipse must be inside',
    ],
    [
      'A: повёрнутый bbox вне сетки',
      testPathWith(
        openContour(
          [arcSeg({ rx: 10, ry: 2, rotation: 90, x: 14, y: 8 })],
          pt(10, 8),
        ),
      ),
      'full ellipse must be inside',
    ],
    [
      'C: конец вне сетки',
      testPathWith(openContour([cubic(2, 2, 3, 2, 25, 2)])),
      'x must be inside 0…24',
    ],
    ['width < 0.1', testPath({ width: 0.05 }), 'path.width must be 0.1…2'],
    ['width > 2', testPath({ width: 2.5 }), 'path.width must be 0.1…2'],
  ])('отклоняет path: %s', (_name, primitive, message) => {
    expect(() =>
      parseSceneValue(withPrimitives(primitive), null, true),
    ).toThrow(message);
  });
});

describe('PATCH: строгий v11', () => {
  const grid = makeTestScene().grid;

  it('принимает v:11 и без v, отклоняет v:5–v:10', () => {
    expect(parseScenePatch({ name: 'Зал' }, grid)).toEqual({ name: 'Зал' });
    expect(parseScenePatch({ v: 11, name: 'Зал' }, grid)).toEqual({
      name: 'Зал',
    });
    for (const version of [5, 6, 7, 8, 9, 10]) {
      expect(() => parseScenePatch({ v: version, name: 'Зал' }, grid)).toThrow(
        'scene version is not supported',
      );
    }
  });

  it('проверяет arc/path в PATCH так же строго, как запись', () => {
    const patch = parseScenePatch(
      { primitives: [testArc({ cx: 8.3, rx: 3.1 }), testPath()] },
      grid,
    );
    expect(patch.primitives).toHaveLength(2);
    expect(patch.primitives?.[0]).toMatchObject({ kind: 'arc', cx: 8.3 });
    expect(() => parseScenePatch({ primitives: [v6Path()] }, grid)).toThrow(
      /v6 path form/,
    );
    expect(() =>
      parseScenePatch(
        { primitives: [testPath({ fillRule: 'nonzero' })] },
        grid,
      ),
    ).toThrow("path.fillRule must be 'evenodd'");
    expect(() =>
      parseScenePatch({ primitives: [testArc({ end: 360 })] }, grid),
    ).toThrow('arc.end must be less than arc.start + 360');
  });
});
