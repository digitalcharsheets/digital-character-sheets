import { wallDashEdges } from './diorama-wall-edges';
import type {
  DioramaPoint,
  DioramaWallDash,
  DioramaWallObject,
} from './diorama-world';
import { pointInPolygon } from './geometry';
import type { ScenePoint } from './model';
import { SCENE_CELL_PX } from './palette';
import { DEFAULT_STROKE_CELLS, wallDashArray } from './surface-style';

/** Замкнутый/открытый мировой контур area-стены. */
export interface AreaWallContour {
  points: ScenePoint[];
  closed: boolean;
}

export interface AreaWallInput {
  id: string;
  opacity: number;
  dash: boolean;
  dashSpacing?: number;
  height: number;
  /** Толщина видимой пунктирной кромки; ритм считается от 0.24 клетки. */
  dashStroke: number;
  contours: AreaWallContour[];
  project: (x: number, y: number, z?: number) => DioramaPoint;
}

interface AreaRing extends AreaWallContour {
  area: number;
  depth: number;
}

function signedArea(points: readonly ScenePoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function centroid(points: readonly ScenePoint[]): ScenePoint {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  }
  return { x: cx / (3 * area), y: cy / (3 * area) };
}

function ringDepth(rings: readonly AreaRing[], index: number): number {
  const point = rings[index].points[0];
  let depth = 0;
  for (let other = 0; other < rings.length; other += 1) {
    if (other === index) continue;
    if (pointInPolygon(point, rings[other].points)) depth += 1;
  }
  return depth;
}

/**
 * Направление наружу от материала area-стены: у внешнего кольца это
 * внешняя нормаль, у дырки — внутренняя (материал лежит снаружи дырки).
 */
function materialNormal(
  a: ScenePoint,
  b: ScenePoint,
  area: number,
  depth: number,
): { x: number; y: number; length: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const inwardX = area >= 0 ? -dy / length : dy / length;
  const inwardY = area >= 0 ? dx / length : -dx / length;
  const side = depth % 2 === 0 ? -1 : 1;
  return { x: inwardX * side, y: inwardY * side, length };
}

export function areaWallObjects(
  inputs: readonly AreaWallInput[],
): DioramaWallObject[] {
  const objects: DioramaWallObject[] = [];
  for (const input of inputs) {
    const rings: AreaRing[] = input.contours
      .filter((contour) => contour.closed && contour.points.length >= 3)
      .map((contour) => ({
        ...contour,
        area: signedArea(contour.points),
        depth: 0,
      }));
    if (rings.length === 0) continue;
    for (let index = 0; index < rings.length; index += 1) {
      rings[index].depth = ringDepth(rings, index);
    }
    const outer = rings.reduce((best, ring) =>
      Math.abs(ring.area) > Math.abs(best.area) ? ring : best,
    );
    const faces: DioramaWallObject['faces'] = [];
    let perimeter = 0;
    let longestVisible = 0;
    let longestNormal = { x: 0, y: 0 };
    for (const ring of rings) {
      const points = ring.points;
      for (let index = 0; index < points.length; index += 1) {
        const a = points[index];
        const b = points[(index + 1) % points.length];
        const normal = materialNormal(a, b, ring.area, ring.depth);
        perimeter += normal.length;
        if (normal.x + normal.y > 0.0001) {
          if (normal.length > longestVisible) {
            longestVisible = normal.length;
            longestNormal = normal;
          }
          faces.push({
            kind: normal.x > normal.y ? 'side-x' : 'side-y',
            points: [
              input.project(a.x, a.y, 0),
              input.project(b.x, b.y, 0),
              input.project(b.x, b.y, input.height),
              input.project(a.x, a.y, input.height),
            ],
          });
        }
      }
    }
    faces.push({
      kind: 'top',
      points: outer.points.map((point) =>
        input.project(point.x, point.y, input.height),
      ),
      ...(rings.length > 1
        ? {
            holes: rings
              .filter((ring) => ring !== outer)
              .map((ring) =>
                ring.points.map((point) =>
                  input.project(point.x, point.y, input.height),
                ),
              ),
          }
        : {}),
    });
    const center = centroid(outer.points);
    const hasNormal = longestVisible > 0 && longestVisible >= perimeter * 0.35;
    const dash: DioramaWallDash | undefined = input.dash
      ? {
          edges: wallDashEdges(faces),
          strokeWidth: Math.round(input.dashStroke * 100) / 100,
          dashArray: wallDashArray(
            Math.round(SCENE_CELL_PX * DEFAULT_STROKE_CELLS * 100) / 100,
            input.dashSpacing,
          ),
        }
      : undefined;
    objects.push({
      kind: 'wall',
      id: input.id,
      depth: center.x + center.y,
      opacity: input.opacity,
      faces,
      occluder: {
        x: center.x,
        y: center.y,
        ...(hasNormal
          ? {
              nx: longestNormal.x / longestVisible,
              ny: longestNormal.y / longestVisible,
            }
          : {}),
        halfWidth: 0,
        area: rings.map((ring) => ({
          points: ring.points,
          closed: true,
        })),
      },
      ...(dash ? { dash } : {}),
    });
  }
  return objects;
}
