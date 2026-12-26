import type {
  DioramaPoint,
  DioramaWallDashEdge,
  DioramaWallFace,
} from './diorama-world';

/**
 * Кромка в каноническом направлении (сверху вниз, затем слева направо):
 * общее ребро top и боковины приходит из разных граней в разном порядке и
 * должно дать один ключ и одну фазу пунктира. `null` — вырожденное ребро.
 */
function normalizeEdge(
  a: DioramaPoint,
  b: DioramaPoint,
): { key: string; edge: { from: DioramaPoint; to: DioramaPoint } } | null {
  const first = roundPoint(a);
  const second = roundPoint(b);
  if (first.x === second.x && first.y === second.y) return null;
  const swap =
    first.y > second.y || (first.y === second.y && first.x > second.x);
  const from = swap ? second : first;
  const to = swap ? first : second;
  return {
    key: `${from.x}:${from.y}/${to.x}:${to.y}`,
    edge: { from, to },
  };
}

function roundPoint(point: DioramaPoint): DioramaPoint {
  return {
    x: Math.round(point.x * 100) / 100,
    y: Math.round(point.y * 100) / 100,
  };
}

/**
 * Видимые кромки пунктирной стены: рёбра только обращённых к камере граней
 * (`wallFaces`) без повторов общих рёбер top/боковин. Так пунктир ложится на
 * верх, вертикали и нижние рёбра передних граней, а скрытые стороны в него
 * не попадают.
 */
export function wallDashEdges(
  faces: readonly Pick<DioramaWallFace, 'points'>[],
): DioramaWallDashEdge[] {
  const edges: DioramaWallDashEdge[] = [];
  const seen = new Set<string>();
  for (const face of faces) {
    for (let index = 0; index < face.points.length; index += 1) {
      const normalized = normalizeEdge(
        face.points[index],
        face.points[(index + 1) % face.points.length],
      );
      if (normalized === null || seen.has(normalized.key)) continue;
      seen.add(normalized.key);
      edges.push(normalized.edge);
    }
  }
  return edges;
}
