import type {
  ScenePrimitive,
  SceneShapePrimitive,
  SceneWallMode,
} from './model';

/**
 * Замкнутая геометрия для режима стены. Это структурная проверка без
 * полигональной библиотеки: `path` считается замкнутым, если у него есть
 * хотя бы один замкнутый контур, а `polygon` — если у него не меньше трёх
 * точек. Открытые `polyline`/`arc`/`path` остаются контурными стенами и поле
 * `wallMode` не хранят.
 */
export function isClosedShapePrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  if (primitive.kind === 'label') return false;
  if (primitive.kind === 'arc') return primitive.closed;
  if (primitive.kind === 'path') {
    return primitive.contours.some(
      (contour) => contour.closed && contour.segments.length > 0,
    );
  }
  if (primitive.kind === 'polygon') return primitive.points.length >= 3;
  return primitive.kind === 'rect' || primitive.kind === 'ellipse';
}

/**
 * Режим стены для рендереров и препятствий: только замкнутая `wall`-фигура.
 * Отсутствие режима у замкнутой стены — v12-дефолт `area`; открытые стены
 * контурные, поэтому режима не имеют.
 */
export function resolveWallMode(
  primitive: ScenePrimitive,
): SceneWallMode | undefined {
  if (
    primitive.kind === 'label' ||
    primitive.role !== 'wall' ||
    !isClosedShapePrimitive(primitive)
  ) {
    return undefined;
  }
  return primitive.wallMode ?? 'area';
}

/**
 * Нормализовать поле режима у фигуры после смены роли/геометрии: у
 * замкнутой стены поле есть (отсутствие — v12-дефолт `area`), у открытой
 * стены и у не-стены — отсутствует. Сами `line`/`area` не переписывает.
 */
export function normalizeWallMode(
  primitive: SceneShapePrimitive,
): SceneShapePrimitive {
  const closedWall =
    primitive.role === 'wall' && isClosedShapePrimitive(primitive);
  if (closedWall) {
    return primitive.wallMode === undefined
      ? { ...primitive, wallMode: 'area' }
      : primitive;
  }
  if (primitive.wallMode === undefined) return primitive;
  const { wallMode: _wallMode, ...rest } = primitive;
  return rest;
}
