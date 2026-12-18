import { describe, expect, it } from 'vitest';

import { mergePrimitives, type ScenePrimitive } from '@/lib/scene';

import {
  circle,
  csgScene,
  expectAreaNear,
  expectBooleanCase,
  expectBooleanFailure,
  expectSameGeometry,
  expectStrictScene,
  primitivesArea,
  rect,
  requestFor,
  runBooleanOk,
  shapeId,
} from '@tests/support/csg-corpus';
import { blob, BLOB_AREA, sCurve } from '@tests/support/csg-cubic-corpus';
import {
  BOWTIE_DEGENERATE_NAME,
  bowtiePolygon,
  expectBaseIdEmptyMatrix,
  expectLimitsAndInvalidMatrix,
  expectMicroLoopMatrix,
  expectNumericDefenseMatrix,
  expectWallMatrix,
  runMatrixCase,
  STAGE4_MATCH_CASES,
  STAGE4_SELF_INTERSECTION_CASES,
  STAGE4_TOUCH_CASES,
} from '@tests/support/csg-stage4';

/**
 * ─── LANDMARK: CSG C4: МАТРИЦА ДЕГЕНЕРАЦИЙ §5.5 ───────────────────────────
 * Матрица L/A/C/N: касания (точка/вершина/сторона/хорда), совпадения рёбер,
 * дуг и фигур, самопересечение операнда evenodd, нулевые/микро-петли,
 * лимиты/ошибки без мутации, стиль/метка/z-order, стены и открытые фигуры.
 * Строки матрицы и их площади — в `tests/support/csg-stage4.ts`; общие
 * инварианты (strict v7, детерминизм, strict A/C, канонический старт, оракул
 * S0) переиспользуются из C1/C2.
 *
 * Зафиксированное поведение движка (не подгоняем):
 *   - касание в точке/вершине — штатный `ok`, детерминированный результат:
 *     внешнее касание даёт две компоненты, внутреннее — дыру-касание,
 *     прямая−круг — дугу с хордой, лишних частей нет;
 *   - совпадения: `A∪A=A`, `A−A=∅`; `A−A` — легальный пустой `ok`, отличимый
 *     от ошибки (у отказа нет `scene`, причина не `ok`);
 *   - самопересечение: S0 разбивает evenodd-операнд в узлах пересечения;
 *     результат точен, пока петли результата не образуют непараллельный
 *     Т-стык. Bowtie ∪ rect(6,4,5,5) даёт `degenerate` (вершина треугольника
 *     в середине стороны rect под углом — документированная политика ядра,
 *     `scene-csg-core.test.ts`), та же пара с вычитанием базы-«банта» — `ok`;
 *   - микро-петли: коллинеарный polygon и микро-треугольник strict-валидны,
 *     но как операнды дают `invalid_operands`; полоса 1e-5 остаётся, 1e-6
 *     (граница допуска точки) — `degenerate`, 1e-7 — схлопывается в пустой
 *     `ok`; микро-выкус почти касания ниже допуска отбрасывается (`ellipse`);
 *   - `numeric`/`ambiguous`/`open-loop` на strict-valid входах не
 *     воспроизведены; защита проверена инъекцией в публичные точки
 *     `booleanComponents`/`mapCsgComponents` и невалидной сценой без strict.
 */

const PI = Math.PI;

describe('CSG C4: касания (L/A/C/N)', () => {
  for (const entry of STAGE4_TOUCH_CASES) {
    it(entry.name, () => {
      runMatrixCase(entry);
    });
  }
});

describe('CSG C4: совпадения рёбер, дуг и фигур', () => {
  for (const entry of STAGE4_MATCH_CASES) {
    it(entry.name, () => {
      runMatrixCase(entry);
    });
  }
});

describe('CSG C4: самопересечение evenodd', () => {
  // Канонический старт петли — часть контракта §5.5 (лексикографически
  // минимальная вершина). `rect − figure-8` держит регрессию: левая
  // C-петля после разбиения пополам обязана начинаться с (5,8), а не с (8,8).
  for (const entry of STAGE4_SELF_INTERSECTION_CASES) {
    it(entry.name, () => {
      runMatrixCase(entry);
    });
  }

  it(BOWTIE_DEGENERATE_NAME, () => {
    // Точный вход: bowtie [4,4],[8,8],[8,4],[4,8] и rect(6,4,5,5). Правая
    // половина «банта» накрыта rect; левый треугольник касается середины
    // левой стороны rect (6,6) под углом — непараллельный Т-стык → отказ.
    const scene = csgScene([bowtiePolygon(), rect(6, 4, 5, 5)]);
    expectStrictScene(scene);
    const request = requestFor(scene.primitives, 'merge');
    expectBooleanFailure(scene, request, 'degenerate');
    expect(mergePrimitives(scene, request.ids)).toBeNull();
    // Та же геометрия с вычитанием базы-«банта» однозначна: правый
    // треугольник накрыт rect, остаётся левый треугольник площадью 4.
    const run = expectBooleanCase(
      scene,
      requestFor(scene.primitives, 'subtract', scene.primitives[0].id),
      { area: 4, kinds: ['polygon'], polygon: { points: 3, holes: 0 } },
    );
    expect(run.results).toHaveLength(1);
  });
});

describe('CSG C4: нулевые и микро-петли', () => {
  it('collinear/микро-треугольник → invalid_operands; полоса 1e-5/1e-6/1e-7; микро-выкус 1e-6/1e-5', () => {
    expectMicroLoopMatrix();
  });
});

describe('CSG C4: лимиты и ошибки без мутации', () => {
  it('лимиты 600/300/32/256 и невалидные операнды: причина, обёртки null, вход не изменён', () => {
    expectLimitsAndInvalidMatrix();
  });

  it('baseId чужой/не из выделения → invalid_operands; пустой результат легален и отличим от ошибки', () => {
    expectBaseIdEmptyMatrix();
  });

  it('закрытая стена — область (роль/метка с верхней); открытые — в invalid выше', () => {
    expectWallMatrix();
  });
});

describe('CSG C4: метка, стиль, z-order и идемпотентность', () => {
  it('касание с меткой: метка у крупнейшей, стиль с верхнего, место верхнего', () => {
    const extra = rect(2, 12, 2, 2);
    const first = circle(8, 8, 2, { label: 'A' });
    const top = circle(12, 8, 2, {
      label: 'B',
      role: 'water',
      opacity: 0.5,
      dash: true,
      dashSpacing: 1.5,
    });
    const scene = csgScene([extra, first, top]);
    expectStrictScene(scene);
    const run = runBooleanOk(scene, requestFor([first, top], 'merge'));
    expect(run.results.map((primitive) => primitive.kind)).toEqual([
      'ellipse',
      'ellipse',
    ]);
    expect(run.results[0].label).toBe('B');
    expect(run.results[1].label).toBeUndefined();
    for (const primitive of run.results) {
      expect(primitive).toMatchObject({
        role: 'water',
        opacity: 0.5,
        dash: true,
        dashSpacing: 1.5,
      });
    }
    // Результат встал на место верхнего операнда, extra остался перед ним.
    expect(
      run.scene.primitives.map((primitive) =>
        primitive.id === extra.id ? 'extra' : 'result',
      ),
    ).toEqual(['extra', 'result', 'result']);
  });

  it('метка верхнего операнда переезжает на крупнейшую часть, а не на верхнюю', () => {
    const big = rect(2, 2, 6, 6);
    const small = circle(18, 8, 1, { label: 'Малая', role: 'water' });
    const scene = csgScene([big, small]);
    expectStrictScene(scene);
    const run = expectBooleanCase(scene, requestFor([big, small], 'merge'), {
      area: 36 + PI,
      kinds: ['polygon', 'ellipse'],
      polygon: { points: 4, holes: 0 },
      ellipses: [{ cx: 18, cy: 8, rx: 1, ry: 1 }],
    });
    expect(run.results.map((primitive) => primitive.label)).toEqual([
      'Малая',
      undefined,
    ]);
    for (const primitive of run.results) expect(primitive.role).toBe('water');
  });

  it('A∪A=A и идемпотентность (rect, blob, S-кривая)', () => {
    const pairs: {
      first: ScenePrimitive;
      second: ScenePrimitive;
      area: number;
    }[] = [
      { first: rect(4, 4, 4, 4), second: rect(4, 4, 4, 4), area: 16 },
      { first: blob(8, 8, 3, 2), second: blob(8, 8, 3, 2), area: BLOB_AREA },
      { first: sCurve(), second: sCurve(), area: 12 },
    ];
    for (const pair of pairs) {
      const scene = csgScene([pair.first, pair.second]);
      expectStrictScene(scene);
      const union = runBooleanOk(scene, requestFor(scene.primitives, 'merge'));
      expect(union.results).toHaveLength(1);
      expectAreaNear(primitivesArea(union.results), pair.area, 'A∪A', 1e-4);
      // Повторное объединение результата с новой копией той же фигуры даёт ту
      // же геометрию: A∪A идемпотентно, а не «толстеет» от повторов.
      const copy = { ...pair.first, id: shapeId() } as ScenePrimitive;
      const scene2 = csgScene([...union.results, copy]);
      expectStrictScene(scene2);
      const again = runBooleanOk(
        scene2,
        requestFor(scene2.primitives, 'merge'),
      );
      expectSameGeometry(again.results, union.results);
      expectAreaNear(
        primitivesArea(again.results),
        pair.area,
        'идемпотентность',
        1e-4,
      );
    }
  });
});

describe('CSG C4: защита от numeric на границах', () => {
  it('инъекция в booleanComponents/mapCsgComponents и NaN-сцена без strict; на strict-valid не воспроизводится', () => {
    expectNumericDefenseMatrix();
  });
});
