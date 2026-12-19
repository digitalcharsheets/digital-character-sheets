import { describe, expect, it } from 'vitest';

import {
  catmullRomBeziers,
  countPrimitivePoints,
  countScenePoints,
  normalizeSceneRecord,
  parseSceneValue,
  pathToPolyline,
  SCENE_LIMITS,
  scenePointCount,
  upgradeSceneV6,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  arcSeg,
  closedContour,
  GROUP_ID,
  line,
  LOCATION_ID,
  openContour,
  pt,
  rawV6,
  testArc,
  testInitiative,
  testPath,
  testPathWith,
  testPortal,
  testToken,
  toCubicSegment,
  v6Path,
  withPrimitives,
} from '@tests/support/curve-validation-shapes';

/**
 * Ленивое чтение v6/v5 и общий бюджет точек. v6-путь (`points`/`closed`)
 * конвертируется в контур C-сегментов Catmull-Rom 1/6 без потери формы;
 * остальные примитивы и поля сцены сохраняются; v5 идёт цепочкой
 * v5→v6→v8→v9→v10→v11, а результат чтения — запись v11 с `texture: 'off'`. Бюджет
 * (`limits.ts`): arc=1, rect/ellipse=4, label=0; path = якоря+2×A.
 */

describe('ленивое чтение v6/v5', () => {
  it('v6: path (open/closed) → C-контур, сэмплы совпадают с Catmull-Rom', () => {
    const points = [pt(1, 1), pt(4, 2), pt(7, 1), pt(9, 3)];
    for (const isClosed of [false, true]) {
      const parsed = normalizeSceneRecord(
        rawV6([
          v6Path({
            points,
            closed: isClosed,
            ...(isClosed ? {} : { width: 0.5 }),
            label: 'Стена',
            groupId: GROUP_ID,
            dash: true,
          }),
        ]),
      )!;
      expect(parsed.v).toBe(11);
      const migrated = parsed.primitives[0] as ScenePathPrimitive;
      expect(migrated).toMatchObject({
        kind: 'path',
        fillRule: 'evenodd',
        label: 'Стена',
        groupId: GROUP_ID,
        dash: true,
      });
      expect(migrated.width).toBe(isClosed ? undefined : 0.5);
      const contour = migrated.contours[0];
      expect(contour.closed).toBe(isClosed);
      expect(contour.start).toEqual(points[0]);
      // C-сегменты — ровно Catmull-Rom 1/6 из `catmullRomBeziers`.
      const beziers = catmullRomBeziers(points, isClosed);
      expect(contour.segments).toEqual(beziers.map(toCubicSegment));
      // Сэмплы v6-кривой (8 шагов на сегмент) совпадают с сэмплами v7-path.
      const reference = testPath({
        contours: [
          {
            closed: isClosed,
            start: points[0],
            segments: beziers.map(toCubicSegment),
          },
        ],
      });
      const expected = parseSceneValue(withPrimitives(reference), null, true)
        .primitives[0] as ScenePathPrimitive;
      expect(pathToPolyline(migrated, 8)).toEqual(pathToPolyline(expected, 8));
    }
  });

  it('v6: порталы, токены, инициатива и группа сохраняются', () => {
    const portal = testPortal();
    const token = testToken();
    const initiative = testInitiative();
    const parsed = normalizeSceneRecord(
      rawV6([v6Path({ groupId: GROUP_ID })], {
        locationId: LOCATION_ID,
        portals: [portal],
        tokens: [token],
        initiative,
      }),
    );
    expect(parsed).toMatchObject({
      v: 11,
      texture: 'off',
      locationId: LOCATION_ID,
      portals: [portal],
      tokens: [token],
      initiative,
    });
    expect(parsed!.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      groupId: GROUP_ID,
    });
  });

  it('v6: contours в v6-записи, closed+width и arc отклоняются', () => {
    expect(normalizeSceneRecord(rawV6([testPath()]))).toBeNull();
    expect(upgradeSceneV6(rawV6([testPath()]))).toBeNull();
    expect(
      normalizeSceneRecord(rawV6([v6Path({ closed: true, width: 0.4 })])),
    ).toBeNull();
    expect(upgradeSceneV6(rawV6([testArc()]))).toBeNull();
  });

  it('v5 читается цепочкой v5→v6→v11, строгий разбор v5 отклоняет', () => {
    const v5 = {
      ...rawV6(
        [
          v6Path({
            points: [pt(1, 1), pt(4, 2)],
            closed: false,
            width: 0.3,
          }),
        ],
        { locationId: LOCATION_ID },
      ),
      v: 5,
    };
    const parsed = normalizeSceneRecord(v5)!;
    expect(parsed.v).toBe(11);
    expect(parsed.texture).toBe('off');
    expect(parsed.locationId).toBe(LOCATION_ID);
    expect(parsed.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      width: 0.3,
    });
    expect(
      (parsed.primitives[0] as ScenePathPrimitive).contours[0].segments,
    ).toHaveLength(1);
    expect(() => parseSceneValue(v5, null, true)).toThrow(
      'scene version is not supported',
    );
    expect(normalizeSceneRecord({ ...v5, v: 4 })).toBeNull();
    expect(upgradeSceneV6(parsed)).toBeNull();
  });
});

describe('бюджет точек: общий helper limits.ts', () => {
  const anchors64 = Array.from({ length: 64 }, (_, i) =>
    pt(i % 24, Math.floor(i / 24)),
  );

  it('v6-path из n опорных точек даёт n (открытый и замкнутый)', () => {
    const openScene = upgradeSceneV6(
      rawV6([v6Path({ points: anchors64, closed: false })]),
    )!;
    expect(openScene.v).toBe(11);
    expect(countScenePoints(openScene.primitives)).toBe(64);
    expect(scenePointCount(openScene)).toBe(64);
    expect(
      (openScene.primitives[0] as ScenePathPrimitive).contours[0].segments,
    ).toHaveLength(63);
    const closedScene = upgradeSceneV6(
      rawV6([v6Path({ points: anchors64, closed: true })]),
    )!;
    expect(countScenePoints(closedScene.primitives)).toBe(64);
    expect(scenePointCount(closedScene)).toBe(64);
    const contour = (closedScene.primitives[0] as ScenePathPrimitive)
      .contours[0];
    expect(contour.segments).toHaveLength(64);
    expect(contour.segments[63]).toMatchObject(anchors64[0]);
  });

  it('v6-сцена на 600 точках читается, превышение отклоняется', () => {
    const ten = Array.from({ length: 10 }, (_, i) =>
      v6Path({
        id: `sp_${String(i + 1).padStart(10, '0')}`,
        points: anchors64,
        closed: false,
      }),
    );
    const polygon = {
      id: 'sp_ABCDEFGHJK',
      kind: 'polygon',
      role: 'floor',
      opacity: 1,
      points: Array.from({ length: 24 }, (_, i) => pt(i, 15)),
    };
    const exact = normalizeSceneRecord(rawV6([...ten.slice(0, 9), polygon]))!;
    expect(exact.v).toBe(11);
    expect(scenePointCount(exact)).toBe(SCENE_LIMITS.totalPointsPerScene);
    expect(countScenePoints(exact.primitives)).toBe(
      SCENE_LIMITS.totalPointsPerScene,
    );
    expect(normalizeSceneRecord(rawV6(ten))).toBeNull();
  });

  it('path: якоря + 2×A, C не считаются; arc=1, rect/ellipse=4, label=0', () => {
    const arcContour = [arcSeg({ rx: 3, ry: 3, x: 10, y: 4 }), line(4, 4)];
    const prims = [
      testPathWith(closedContour(arcContour, pt(4, 4)), {
        id: 'sp_0000000001',
      }),
      testPathWith(openContour([...arcContour, line(10, 7)], pt(4, 4)), {
        id: 'sp_0000000002',
      }),
      testPath({ id: 'sp_0000000003' }),
      testArc({ id: 'sp_0000000004' }),
      {
        id: 'sp_0000000005',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 2,
        h: 2,
      },
      {
        id: 'sp_0000000006',
        kind: 'ellipse',
        role: 'water',
        opacity: 1,
        cx: 8,
        cy: 6,
        rx: 2.5,
        ry: 1.5,
      },
      {
        id: 'sp_ABCDEFGHJK',
        kind: 'label',
        x: 2,
        y: 2,
        text: 'Метка',
        opacity: 1,
      },
    ];
    const parsed = parseSceneValue(withPrimitives(...prims), null, true);
    expect(parsed.primitives.map(countPrimitivePoints)).toEqual([
      4, 6, 3, 1, 4, 4, 0,
    ]);
    expect(countScenePoints(parsed.primitives)).toBe(22);
    expect(scenePointCount(parsed)).toBe(22);
  });

  it('ровно 600 точек проходят, 604 отклоняются', () => {
    const contour = openContour(
      Array.from({ length: 8 }, (_, i) => line(i === 7 ? 0 : i + 1, 0)),
      pt(0, 0),
    );
    const manyContours = (id: string) => ({
      id,
      kind: 'path',
      role: 'floor',
      opacity: 1,
      fillRule: 'evenodd',
      contours: Array.from({ length: 32 }, () => contour),
    });
    const rects = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: `sp_${String(i + 100).padStart(10, '0')}`,
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 0,
        y: 0,
        w: 1,
        h: 1,
      }));
    const parsed = parseSceneValue(
      withPrimitives(
        manyContours('sp_0000000001'),
        manyContours('sp_0000000002'),
        ...rects(6),
      ),
      null,
      true,
    );
    expect(scenePointCount(parsed)).toBe(SCENE_LIMITS.totalPointsPerScene);
    expect(countScenePoints(parsed.primitives)).toBe(
      SCENE_LIMITS.totalPointsPerScene,
    );
    const over = withPrimitives(
      manyContours('sp_0000000001'),
      manyContours('sp_0000000002'),
      ...rects(7),
    );
    expect(() => parseSceneValue(over, null, true)).toThrow(
      `scene.points is longer than ${SCENE_LIMITS.totalPointsPerScene}`,
    );
  });
});
