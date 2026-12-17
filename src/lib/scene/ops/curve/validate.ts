import type { ScenePoint } from '../../model';
import type { CurveLine, CurveRegion, CurveSegment } from './segments';
import { CURVE_EPS, CurveGeometryError, type CurveFailure } from './tolerances';

/**
 * ─── LANDMARK: CURVE VALIDATION ───────────────────────────────────────────
 * Общие для boundary.ts и boolean.ts проверки входа и перевод исключений в
 * CurveFailure. Вынесено в отдельный внутренний модуль, чтобы граница
 * (`boundary.ts`) и булевы операции (`boolean.ts`) не держали две копии
 * одной и той же политики ошибок; в публичный фасад модуль не входит.
 *
 * Нечисловые координаты, неположительные радиусы и вырожденный sweep дуги —
 * ошибка входа, а не пустой результат: без проверки такие сегменты молча
 * выпадали бы из разбиения, и операция отдавала бы «успех» с потерянной
 * геометрией.
 */

const TWO_PI = Math.PI * 2;

export function finitePoint(point: ScenePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * Ожидаемый сбой ядра (`CurveGeometryError`) сохраняет свою причину; любое
 * другое исключение — `exception`, чтобы наружу не летело ничего, кроме
 * Result-типа.
 */
export function toFailure(error: unknown): CurveFailure {
  if (error instanceof CurveGeometryError) {
    return { ok: false, reason: error.reason, message: error.message };
  }
  return {
    ok: false,
    reason: 'exception',
    message: error instanceof Error ? error.message : undefined,
  };
}

function segmentNumbersFinite(segment: CurveSegment): boolean {
  if (segment.kind === 'L') {
    return finitePoint(segment.a) && finitePoint(segment.b);
  }
  if (segment.kind === 'A') {
    return (
      Number.isFinite(segment.cx) &&
      Number.isFinite(segment.cy) &&
      Number.isFinite(segment.rx) &&
      Number.isFinite(segment.ry) &&
      Number.isFinite(segment.rotation) &&
      Number.isFinite(segment.start) &&
      Number.isFinite(segment.end)
    );
  }
  return (
    finitePoint(segment.p0) &&
    finitePoint(segment.c1) &&
    finitePoint(segment.c2) &&
    finitePoint(segment.p3)
  );
}

export function assertFiniteRegion(region: CurveRegion): void {
  for (const contour of region.contours) {
    for (const segment of contour.segments) {
      if (!segmentNumbersFinite(segment)) {
        throw new CurveGeometryError(
          'numeric',
          'нечисловые координаты сегмента региона',
        );
      }
      if (segment.kind === 'A') {
        if (!(segment.rx > 0) || !(segment.ry > 0)) {
          throw new CurveGeometryError(
            'numeric',
            'радиусы дуги должны быть положительными',
          );
        }
        const sweep = Math.abs(segment.end - segment.start);
        if (sweep <= CURVE_EPS.angle || sweep > TWO_PI + CURVE_EPS.angle) {
          throw new CurveGeometryError('numeric', 'недопустимый sweep дуги');
        }
      }
    }
  }
}

export function assertFiniteLine(line: CurveLine): void {
  if (!finitePoint(line.a) || !finitePoint(line.b)) {
    throw new CurveGeometryError(
      'numeric',
      'нечисловые координаты прямой разреза',
    );
  }
}
