/**
 * ─── LANDMARK: CURVE CORE FACADE ──────────────────────────────────────────
 * Узкий публичный фасад геометрического ядра L/A/C. Внутренние модули
 * (`segments`, `intersect`, `split`, `flatten`, `region`, `boundary`,
 * `loops`, `boolean`, `adapters`, `svg`) знают друг о друге по относительным путям;
 * снаружи (нож, CSG, рендер, тесты) импортируют только этот фасад — через
 * `@/lib/scene`. Ядро не зависит от UI, ролей и схемы сцены.
 */

export {
  CURVE_EPS,
  CurveGeometryError,
  type CurveFailure,
  type CurveFailureReason,
} from './tolerances';

export {
  arcAngleAtPoint,
  arcContainsAngle,
  arcLength,
  arcParamOfAngle,
  arcPointAtAngle,
  arcSweep,
  arcsShareEllipse,
  boundsIntersect,
  boundsUnion,
  canonicalizeArc,
  reverseSegment,
  segmentBounds,
  segmentEnd,
  segmentLength,
  segmentPointAt,
  segmentStart,
  segmentTangentAt,
  segmentUnitTangent,
  svgArcCenter,
  translateSegment,
  type CanonicalArc,
  type CurveArc,
  type CurveBounds,
  type CurveComponent,
  type CurveContour,
  type CurveCubic,
  type CurveLine,
  type CurveLoop,
  type CurveRegion,
  type CurveSegment,
} from './segments';

export {
  crossSegmentWithLine,
  intersectSegmentWithLine,
  intersectSegments,
  selfIntersections,
  type LineCrossing,
  type SegmentIntersection,
} from './intersect';

export {
  splitSegmentAt,
  splitSegmentAtParams,
  splitSegmentByLine,
} from './split';

export {
  flattenContour,
  flattenLoop,
  flattenSegment,
  segmentParamAtLength,
  segmentPartialLength,
} from './flatten';

export {
  curveBoundsOfSegments,
  curveComponentsArea,
  curveLoopArea,
  curveLoopSignedArea,
  curveRegionBounds,
  loopInteriorPoint,
  pointInComponents,
  pointInContour,
  pointInLoop,
  pointInRegion,
} from './region';

export {
  classifyBoundary,
  splitContours,
  splitOperandPair,
  splitOperandSet,
  splitPiecesByLine,
  type BoundaryPiece,
} from './boundary';

export { assembleLoops, nestLoops } from './loops';

export {
  booleanCurved,
  componentsToCurveRegion,
  splitRegionByLine,
  type BooleanOp,
  type CurveBooleanResult,
  type CurveBooleanSuccess,
  type CurveSplitResult,
  type CurveSplitSuccess,
} from './boolean';

export { toCurveContours, toCurveRegion, toCurveSegments } from './adapters';

export {
  arcPrimitiveToSvgD,
  contoursToSvgD,
  curveSegmentsToSvgD,
  pathPrimitiveToSvgD,
} from './svg';
