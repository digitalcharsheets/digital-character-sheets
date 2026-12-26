import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  DIORAMA_ISO_MAX_SCALE,
  DIORAMA_LOD,
  dioramaCurveToleranceCells,
  dioramaObjects,
  dioramaPrimitiveContours,
  ellipseStepsForProfile,
  hitFlattenToleranceCells,
  KNIFE_TARGET_LOD,
  knifePrimitiveIdsCrossedBySegment,
  knifeTargetEllipseSteps,
  parseSceneValue,
  SILHOUETTE_TOLERANCE_PX,
  toRenderModelFromRecord,
  wallEllipseStepCap,
  type ScenePrimitive,
} from '@/lib/scene';
import { primitivePolygon } from '@/lib/scene/ops/polygon-geometry';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  arcSilhouettePx,
  cubicSilhouettePx,
  ellipseSilhouettePx,
} from '@tests/support/scene-lod-probe';
import {
  STRESS_EXPECTED,
  STRESS_RECORD,
} from '@tests/support/scene-lod-stress';

/**
 * ─── LANDMARK: LOD SILHOUETTE / INVARIANTS ────────────────────────────────
 * Приёмка LOD (G3.1): стрелка силуэта в диораме ≤ 0.35 px (решение 0.3–0.4),
 * сэмплы детерминированы, данные `arc`/`path` и CSG/нож-результат не
 * меняются, потолки и сценовый бюджет работают. Стрелка измеряется
 * сравнением реального контура диорамы с плотной аналитикой в экранных px.
 */

const CELL = 40;
const EPSILON = 0.005;

function ellipse(
  rx: number,
  ry: number,
  role: 'floor' | 'wall' = 'floor',
): Extract<ScenePrimitive, { kind: 'ellipse' }> {
  return {
    id: 'sp_EEEEEEEEEE',
    kind: 'ellipse',
    role,
    opacity: 1,
    cx: 8,
    cy: 8,
    rx,
    ry,
  };
}

function arc(rx: number, ry: number): Extract<ScenePrimitive, { kind: 'arc' }> {
  return {
    id: 'sp_AAAAAAAAAA',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx,
    ry,
    start: 0,
    end: 180,
    closed: false,
    width: 0.24,
  };
}

function curve(scale: number): Extract<ScenePrimitive, { kind: 'path' }> {
  return {
    id: 'sp_PPPPPPPPPP',
    kind: 'path',
    role: 'wall',
    opacity: 1,
    fillRule: 'evenodd',
    width: 0.24,
    contours: [
      {
        closed: false,
        start: { x: 8 - scale, y: 8 },
        segments: [
          {
            type: 'C',
            c1x: 8 - scale,
            c1y: 8 - scale * 1.8,
            c2x: 8 + scale,
            c2y: 8 - scale * 1.8,
            x: 8 + scale,
            y: 8,
          },
        ],
      },
    ],
  };
}

describe('LOD: стрелка силуэта в экранных px', () => {
  it('эллипсы пола и стен: 0,35 px на всех размерах, включая r=7,5', () => {
    const shapes = [
      ellipse(7.5, 7.5),
      ellipse(2, 1, 'wall'),
      ellipse(1.35, 0.95, 'wall'),
      ellipse(0.5, 0.4, 'wall'),
      ellipse(0.45, 0.45, 'wall'),
    ];
    for (const shape of shapes) {
      const sagitta = ellipseSilhouettePx(shape, dioramaPrimitiveContours);
      expect(sagitta, `эллипс ${shape.rx}×${shape.ry}`).toBeLessThanOrEqual(
        SILHOUETTE_TOLERANCE_PX + EPSILON,
      );
    }
  });

  it('дуги и C-кривые: стрелка ≤ 0,35 px', () => {
    for (const shape of [arc(3, 3), arc(0.75, 0.6)]) {
      const sagitta = arcSilhouettePx(shape, dioramaPrimitiveContours);
      expect(sagitta, `дуга ${shape.rx}×${shape.ry}`).toBeLessThanOrEqual(
        SILHOUETTE_TOLERANCE_PX + EPSILON,
      );
    }
    for (const shape of [curve(0.6), curve(1.05)]) {
      const sagitta = cubicSilhouettePx(shape, dioramaPrimitiveContours);
      expect(sagitta).toBeLessThanOrEqual(SILHOUETTE_TOLERANCE_PX + EPSILON);
    }
  });

  it('адаптивные шаги: маленький эллипс дешевле 48, большой — не грубее допуска', () => {
    const small = ellipseStepsForProfile(0.45, 0.45, {
      wall: true,
      maxSteps: wallEllipseStepCap(1),
    });
    const large = ellipseStepsForProfile(7.5, 7.5);
    expect(small).toBeLessThan(48);
    expect(small % 4).toBe(0);
    expect(large).toBeGreaterThanOrEqual(48);
    expect(large % 4).toBe(0);
    // Кардинальные точки (0/90/180/270°) в выборке — контур симметричен.
    const points = dioramaPrimitiveContours(ellipse(1.35, 0.95, 'wall'))[0]
      .points;
    expect(points.length % 4).toBe(0);
    expect(points[0].x).toBeCloseTo(
      (8 + 1.35 - 8) * Math.cos(Math.PI / 6) * CELL,
      6,
    );
  });

  it('допуски в клетках согласованы с экранным допуском', () => {
    const curveCells = dioramaCurveToleranceCells();
    const hitCells = hitFlattenToleranceCells();
    expect(curveCells * CELL * DIORAMA_ISO_MAX_SCALE).toBeCloseTo(
      SILHOUETTE_TOLERANCE_PX,
      9,
    );
    expect(hitCells * CELL).toBeCloseTo(SILHOUETTE_TOLERANCE_PX, 9);
    // Диорама с поправкой на изометрию строже плоского допуска.
    expect(curveCells).toBeLessThan(hitCells);
  });
});

describe('LOD: детерминизм и неизменность данных', () => {
  const primitives: ScenePrimitive[] = [
    arc(3, 2),
    curve(1.1),
    ellipse(1.5, 1, 'wall'),
  ];

  it('повторный рендер даёт те же контуры и ту же разметку', () => {
    const first = primitives.map((primitive) =>
      dioramaPrimitiveContours(primitive),
    );
    const second = primitives.map((primitive) =>
      dioramaPrimitiveContours(primitive),
    );
    expect(second).toEqual(first);
    const record = makeTestScene({ primitives });
    const model = toRenderModelFromRecord(record);
    const markupA = renderToStaticMarkup(
      createElement(DioramaSvg, { scene: model }),
    );
    const markupB = renderToStaticMarkup(
      createElement(DioramaSvg, { scene: model }),
    );
    expect(markupB).toBe(markupA);
  });

  it('arc/path/ellipse в данных не меняются от рендера flat и диорамы', () => {
    const record = makeTestScene({ primitives });
    const parsed = parseSceneValue(record, new Set(), true);
    const before = JSON.stringify(parsed.primitives);
    const model = toRenderModelFromRecord(record);
    renderToStaticMarkup(createElement(DioramaSvg, { scene: model }));
    renderToStaticMarkup(createElement(SceneSvg, { scene: model }));
    expect(JSON.stringify(parsed.primitives)).toBe(before);
    const arcData = parsed.primitives.find((item) => item.kind === 'arc');
    expect(arcData).toMatchObject({
      kind: 'arc',
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 2,
      start: 0,
      end: 180,
    });
    const pathData = parsed.primitives.find((item) => item.kind === 'path');
    expect(
      pathData?.kind === 'path' && pathData.contours[0].segments[0],
    ).toMatchObject({ type: 'C', c1x: 8 - 1.1, c1y: 8 - 1.1 * 1.8 });
  });
});

describe('LOD: нож-таргетинг, CSG-дефолт и сценовый бюджет', () => {
  it('CSG/нож-результат остаётся на 32-угольнике; таргетинг адаптивен', () => {
    const shape = ellipse(0.5, 0.5);
    const defaultPolygon = primitivePolygon(shape)!;
    // 32 вершины + замыкающая = 33 точки кольца.
    expect(defaultPolygon[0]).toHaveLength(33);
    const targetSteps = knifeTargetEllipseSteps(0.5, 0.5);
    expect(targetSteps).toBeLessThan(32);
    expect(targetSteps % 4).toBe(0);
    const target = primitivePolygon(shape, { ellipseSegments: targetSteps })!;
    expect(target[0]).toHaveLength(targetSteps + 1);
    // Дефолт `primitivePolygon` не изменился от LOD.
    expect(primitivePolygon(shape, {})![0]).toHaveLength(33);
  });

  it('таргетинг ножа по эллипсу по-прежнему находит пересечение', () => {
    const scene = makeTestScene({
      primitives: [
        {
          id: 'sp_EL',
          kind: 'ellipse',
          role: 'floor',
          opacity: 1,
          cx: 8,
          cy: 8,
          rx: 2,
          ry: 2,
        },
      ],
    });
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, { x: 5, y: 8 }, { x: 11, y: 8 }),
    ).toEqual(['sp_EL']);
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, { x: 0, y: 0 }, { x: 1, y: 1 }),
    ).toEqual([]);
  });

  it('сценовый потолок стен-эллипсов: 100 → 40, 300 → 13, 0 → 96', () => {
    expect(wallEllipseStepCap(0)).toBe(DIORAMA_LOD.wallEllipse.max);
    expect(wallEllipseStepCap(100)).toBe(40);
    expect(wallEllipseStepCap(300)).toBe(13);
    expect(wallEllipseStepCap(10000)).toBe(DIORAMA_LOD.wallEllipse.min);
  });

  it('плотная стеновая сцена укладывается в бюджет шагов', () => {
    const count = 150;
    const primitives: ScenePrimitive[] = [];
    for (let index = 0; index < count; index += 1) {
      primitives.push({
        id: `sp_WE${String(index).padStart(8, '0')}`,
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 1.5 + (index % 15) * 1.4,
        cy: 1.5 + Math.floor(index / 15) * 2,
        rx: 3,
        ry: 2,

        wallMode: 'line',
      });
    }
    const model = toRenderModelFromRecord(makeTestScene({ primitives }));
    // Адаптивный шаг без сценового потолка — 48; с потолком 150 → 27.
    const cap = wallEllipseStepCap(count);
    expect(cap).toBe(27);
    expect(ellipseStepsForProfile(3, 2, { wall: true, maxSteps: cap })).toBe(
      cap,
    );
    const objects = dioramaObjects(model);
    // 150 эллипсов × (27 рёбер + 27 кубов) — не больше бюджета сцены.
    expect(objects.length).toBeLessThanOrEqual(count * cap * 2);
    expect(objects.length).toBeGreaterThan(count * 20);
  });
});

describe('LOD: стресс-фикстура', () => {
  it('состав стресса: 240 фигур, 180 стен-эллипсов, 20 пола, 20 дуг, 20 кривых', () => {
    expect(STRESS_EXPECTED).toEqual({
      figures: 240,
      wallEllipses: 180,
      floorEllipses: 20,
      arcs: 20,
      paths: 20,
    });
    const counts = {
      wallEllipses: 0,
      floorEllipses: 0,
      arcs: 0,
      paths: 0,
    };
    for (const primitive of STRESS_RECORD.primitives) {
      if (primitive.kind === 'ellipse' && primitive.role === 'wall') {
        counts.wallEllipses += 1;
      } else if (primitive.kind === 'ellipse') {
        counts.floorEllipses += 1;
      } else if (primitive.kind === 'arc') {
        counts.arcs += 1;
      } else if (primitive.kind === 'path') {
        counts.paths += 1;
      }
    }
    expect(counts).toEqual({
      wallEllipses: 180,
      floorEllipses: 20,
      arcs: 20,
      paths: 20,
    });
    expect(STRESS_RECORD.primitives).toHaveLength(240);
    expect(KNIFE_TARGET_LOD.tolerancePx).toBe(0.5);
  });
});
