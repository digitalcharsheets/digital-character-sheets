import type { ScenePoint } from '../../model';
import {
  boundsContain,
  distanceToLoop,
  orientLoop,
  pointDistance,
  signedCurvatureAt,
  wrapToPi,
} from './loop-geometry';
import {
  curveBoundsOfSegments,
  curveLoopSignedArea,
  loopInteriorPoint,
  pointInLoop,
} from './region';
import {
  arcsShareEllipse,
  canonicalizeArc,
  segmentEnd,
  segmentLength,
  segmentStart,
  segmentUnitTangent,
  type CurveArc,
  type CurveBounds,
  type CurveComponent,
  type CurveLoop,
  type CurveSegment,
} from './segments';
import { CURVE_EPS, type CurveFailure } from './tolerances';

/**
 * ─── LANDMARK: CURVE LOOPS ─────────────────────────────────────────────────
 * Сборка ориентированной границы («интерьер слева») в простые замкнутые петли
 * и вложенность петель в компоненты (внешняя + дырки).
 *
 * Сборка идёт по классическому обходу граней: в узле продолжение выбирается
 * как первое исходящее ребро по часовой стрелке от направления «назад» по
 * входящему ребру. Направления берутся по истинным касательным, а не по
 * хордам: у двух касающихся окружностей хорды в узле касания смотрят в разные
 * стороны и дают неверный выбор, а касательные — точный. Касание, при котором
 * несколько исходящих рёбер имеют одинаковое начальное направление,
 * разрешается по знаковой кривизне; если и она совпадает — честный отказ
 * `ambiguous`, а не случайный порядок.
 *
 * Замкнутый обход может проходить через узел несколько раз (восьмёрка из двух
 * касающихся окружностей, дырка, касающаяся внешней петли). Такой обход
 * разрезается стеком на простые петли: стек хранит путь без повторных узлов,
 * а встреча уже пройденного узла вырезает замкнувшийся кусок.
 */

const TWO_PI = Math.PI * 2;

/** Сегменты короче этого не влияют на геометрию и не образуют рёбер. */
const ZERO_LENGTH = CURVE_EPS.length;
/**
 * Самопетля-микроребро: концы слиплись в один узел, а длина ниже dedupePoint.
 * Это след разбиения в точности касания, а не настоящая петля; настоящий
 * замкнутый сегмент (полный круг, замкнутая кубика) заведомо длиннее.
 */
const MICRO_SELF_LOOP = CURVE_EPS.dedupePoint;
/**
 * Порог неоднозначности выбора продолжения в узле. Шире CURVE_EPS.angle:
 * при касании точка разбиения известна с погрешностью до onCurve, поэтому
 * касательные двух кривых в общем узле расходятся на ~1e-7…1e-6 рад. При
 * пороге 1e-9 tie-break по кривизне просто не срабатывал бы, и выбор решал бы
 * шум округления.
 */
const NODE_TIE_ANGLE = 1e-5;
/**
 * Различение кандидатов по кривизне: кривизна измеряется в 1/клетку, поэтому
 * сравниваем отклонение касательной на шаге пробы (Δκ·probe) с угловым
 * допуском. Ближе — кривые локально неразличимы, честный отказ.
 */
const CURVATURE_TIE = CURVE_EPS.angle / CURVE_EPS.probe;
/** Допуск на угловую щель при слиянии дуг одного эллипса (рад). */
const MAX_CONTIGUITY_ANGLE = 1e-3;
/** «Вплотную к чужой петле»: внутренняя точка ближе этого — неоднозначность. */
const NEAR_LOOP_EPS = CURVE_EPS.point;

// ─── Кластеризация концов в узлы ────────────────────────────────────────────

interface NodeCluster {
  /** Индекс узла для каждой точки входа (в порядке edges: start, end). */
  nodeOf: number[];
  nodeCount: number;
}

/**
 * Объединяет концы сегментов в узлы с допуском CURVE_EPS.point. Пространственный
 * хэш с ячейкой размером в допуск: точка может совпасть только с точкой из
 * своей или соседней ячейки, поэтому хватает 3×3. Объединение транзитивное
 * (union-find): цепочка концов, каждый из которых рядом с предыдущим,
 * образует один узел. Номера узлов назначаются по первому появлению — от
 * порядка рёбер зависит детерминированность дальнейшего обхода.
 */
function clusterEndpoints(points: ScenePoint[]): NodeCluster {
  if (points.length === 0) return { nodeOf: [], nodeCount: 0 };
  const parent = points.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    let current = index;
    while (parent[current] !== root) {
      const next = parent[current];
      parent[current] = root;
      current = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (rootA < rootB) parent[rootB] = rootA;
    else parent[rootA] = rootB;
  };

  const cell = CURVE_EPS.point;
  const buckets = new Map<string, number[]>();
  const cellKey = (cx: number, cy: number): string => `${cx},${cy}`;
  for (let index = 0; index < points.length; index += 1) {
    const p = points[index];
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = buckets.get(cellKey(cx + dx, cy + dy));
        if (!bucket) continue;
        for (const other of bucket) {
          const q = points[other];
          if (Math.hypot(q.x - p.x, q.y - p.y) <= CURVE_EPS.point) {
            union(index, other);
          }
        }
      }
    }
    const key = cellKey(cx, cy);
    const own = buckets.get(key);
    if (own) own.push(index);
    else buckets.set(key, [index]);
  }

  const nodeByRoot = new Map<number, number>();
  const nodeOf = points.map((_, index) => {
    const root = find(index);
    let node = nodeByRoot.get(root);
    if (node === undefined) {
      node = nodeByRoot.size;
      nodeByRoot.set(root, node);
    }
    return node;
  });
  return { nodeOf, nodeCount: nodeByRoot.size };
}

// ─── Рёбра и обход ──────────────────────────────────────────────────────────

interface EdgeInfo {
  segment: CurveSegment;
  startNode: number;
  endNode: number;
}

/** Стыкуются ли концы сегментов по кольцу (включая замыкание). */
function segmentsAreContinuous(segments: CurveSegment[]): boolean {
  if (segments.length === 0) return true;
  for (let index = 0; index < segments.length; index += 1) {
    const end = segmentEnd(segments[index]);
    const nextStart = segmentStart(segments[(index + 1) % segments.length]);
    if (pointDistance(end, nextStart) > CURVE_EPS.point) return false;
  }
  return true;
}

/**
 * Режет замкнутый обход на простые петли по повторным узлам. Стек копит путь,
 * в котором узлы не повторяются; когда очередное ребро начинается в узле,
 * уже лежащем на стеке, кусок от этого узла до конца стека замкнут и
 * вырезается петлёй. Остаток стека после всего обхода замыкается сам: обход
 * был замкнут, а все повторные узлы к этому моменту вырезаны.
 */
function splitWalkIntoSimpleLoops(
  walk: number[],
  edges: EdgeInfo[],
): number[][] {
  const loops: number[][] = [];
  let stackEdges: number[] = [];
  let stackNodes: number[] = [];
  for (const edge of walk) {
    const startNode = edges[edge].startNode;
    const at = stackNodes.indexOf(startNode);
    if (at !== -1) {
      loops.push(stackEdges.slice(at));
      stackEdges = stackEdges.slice(0, at);
      stackNodes = stackNodes.slice(0, at);
    }
    stackEdges.push(edge);
    stackNodes.push(startNode);
  }
  if (stackEdges.length > 0) loops.push(stackEdges);
  return loops;
}

// ─── Слияние соседних сегментов ─────────────────────────────────────────────

/**
 * Слияние двух соседних дуг одного эллипса. Допустимы только одинаковый знак
 * sweep (иначе дуга развернулась бы назад) и суммарный |sweep| < 2π−eps:
 * полный круг из двух дуг не сворачивается в один 2π-сегмент, иначе шов
 * исчезает и разбиение/пересечения снова получают вырожденный полный оборот.
 * Углы концов сводятся в канонический кадр эллипса, щель по модулю 2π
 * закрывается сдвигом на 2π·k.
 */
function mergeArcs(a: CurveArc, b: CurveArc): CurveArc | null {
  if (!arcsShareEllipse(a, b)) return null;
  const sweepA = a.end - a.start;
  const sweepB = b.end - b.start;
  if (sweepA === 0 || sweepB === 0) return null;
  if (sweepA * sweepB <= 0) return null;
  const totalSweep = Math.abs(sweepA) + Math.abs(sweepB);
  if (totalSweep >= TWO_PI - CURVE_EPS.angle) return null;
  if (pointDistance(segmentEnd(a), segmentStart(b)) > CURVE_EPS.point) {
    return null;
  }

  const ca = canonicalizeArc(a);
  const cb = canonicalizeArc(b);
  // Угол начала b в том же кадре, что и конец a; k подбирает нужный оборот.
  const k = Math.round((ca.end - cb.start) / TWO_PI);
  const startB = cb.start + TWO_PI * k;
  const gapAngle = startB - ca.end;
  // Щель меряем именно углом: концы уже сошлись в point-допуске, а угол между
  // ними должен быть мал, иначе k выбран неверно (разные обороты эллипса).
  if (Math.abs(gapAngle) > MAX_CONTIGUITY_ANGLE) return null;

  // Конец берём из b (в общем кадре), чтобы стык с последующим сегментом не
  // накапливал угловую щель; sweep тогда отличается от суммы на gapAngle.
  const end = cb.end + TWO_PI * k;
  const sweep = end - ca.start;
  if (Math.sign(sweep) !== Math.sign(sweepA)) return null;
  if (!(Math.abs(sweep) < TWO_PI - CURVE_EPS.angle)) return null;
  return {
    kind: 'A',
    cx: ca.cx,
    cy: ca.cy,
    rx: ca.rx,
    ry: ca.ry,
    rotation: ca.rotation,
    start: ca.start,
    end,
  };
}

/** Слияние пары соседних сегментов; null — сливать нельзя. */
function mergeAdjacent(a: CurveSegment, b: CurveSegment): CurveSegment | null {
  if (a.kind === 'L' && b.kind === 'L') {
    if (pointDistance(segmentEnd(a), segmentStart(b)) > CURVE_EPS.point) {
      return null;
    }
    const ta = segmentUnitTangent(a, 1);
    const tb = segmentUnitTangent(b, 0);
    const cross = ta.x * tb.y - ta.y * tb.x;
    const dot = ta.x * tb.x + ta.y * tb.y;
    // Одно направление (dot>0) и угол между касательными в пределах допуска:
    // при уже состыкованных концах это и есть коллинеарность.
    if (dot <= 0) return null;
    if (Math.abs(Math.atan2(cross, dot)) > CURVE_EPS.angle) return null;
    return { kind: 'L', a: { ...a.a }, b: { ...b.b } };
  }
  if (a.kind === 'A' && b.kind === 'A') return mergeArcs(a, b);
  // C+C не сливаем: строгие кубические фрагменты остаются как получены.
  return null;
}

/**
 * Циклическое слияние соседних сегментов петли: после каждого успешного
 * слияния проход начинается заново, чтобы цепочки (несколько коллинеарных
 * L или дуг подряд) свернулись в один сегмент, включая пару через замыкание.
 */
function mergeLoopSegments(segments: CurveSegment[]): CurveSegment[] {
  let current = segments.filter((seg) => segmentLength(seg) > ZERO_LENGTH);
  let changed = true;
  while (changed && current.length > 1) {
    changed = false;
    for (let index = 0; index < current.length; index += 1) {
      const nextIndex = (index + 1) % current.length;
      const merged = mergeAdjacent(current[index], current[nextIndex]);
      if (!merged) continue;
      if (current.length === 2) {
        current = [merged];
      } else if (nextIndex === 0) {
        // Пара через замыкание кольца: последний элемент + первый.
        current = [merged, ...current.slice(1, current.length - 1)];
      } else {
        current = [
          ...current.slice(0, index),
          merged,
          ...current.slice(nextIndex + 1),
        ];
      }
      changed = true;
      break;
    }
  }
  return current;
}

// ─── Сборка петель ──────────────────────────────────────────────────────────

/**
 * Собирает ориентированные куски границы в простые замкнутые петли.
 * Вход: куски, ориентированные «интерьер слева», с состыкованными концами.
 * Выход: петли без повторных узлов, соседние L и дуги одного эллипса слиты.
 * Ошибки: `open-loop` — обрыв, нестыковка, небиективный выбор продолжения;
 * `ambiguous` — касание с неразличимыми кандидатами (равные касательная и
 * кривизна). Никаких частичных результатов: при ошибке возвращается отказ.
 */
export function assembleLoops(
  boundary: CurveSegment[],
): { ok: true; loops: CurveLoop[] } | CurveFailure {
  const input = boundary.filter((seg) => segmentLength(seg) > ZERO_LENGTH);
  if (input.length === 0) return { ok: true, loops: [] };

  const endpoints: ScenePoint[] = [];
  for (const seg of input) endpoints.push(segmentStart(seg), segmentEnd(seg));
  const { nodeOf, nodeCount } = clusterEndpoints(endpoints);

  const edges: EdgeInfo[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const segment = input[index];
    const startNode = nodeOf[2 * index];
    const endNode = nodeOf[2 * index + 1];
    if (startNode === endNode && segmentLength(segment) <= MICRO_SELF_LOOP) {
      continue;
    }
    edges.push({ segment, startNode, endNode });
  }
  if (edges.length === 0) return { ok: true, loops: [] };

  const outgoing: number[][] = Array.from({ length: nodeCount }, () => []);
  for (let edge = 0; edge < edges.length; edge += 1) {
    outgoing[edges[edge].startNode].push(edge);
  }
  const startTangents = edges.map((edge) =>
    segmentUnitTangent(edge.segment, 0),
  );
  const endTangents = edges.map((edge) => segmentUnitTangent(edge.segment, 1));
  const curvatureCache: (number | null)[] = edges.map(() => null);
  const curvatureOf = (edge: number): number => {
    const cached = curvatureCache[edge];
    if (cached !== null) return cached;
    const value = signedCurvatureAt(edges[edge].segment, 0);
    curvatureCache[edge] = value;
    return value;
  };

  // next(e): продолжение обхода. У гладкого продолжения delta=π; у касающихся
  // колец соседнее кольцо стоит ровно в направлении «назад» (delta≈0) и
  // перехватывает обход — получается восьмёрка, которую разрежет стек.
  const nextEdge = new Array<number>(edges.length).fill(-1);
  for (let edge = 0; edge < edges.length; edge += 1) {
    const node = edges[edge].endNode;
    const candidates = outgoing[node];
    if (candidates.length === 0) {
      return {
        ok: false,
        reason: 'open-loop',
        message: `ребро ${edge} обрывается в узле ${node}: нет исходящего ребра`,
      };
    }
    const tin = endTangents[edge];
    const backAngle = Math.atan2(-tin.y, -tin.x);
    const scored = candidates.map((out) => {
      const tout = startTangents[out];
      const signed = wrapToPi(Math.atan2(tout.y, tout.x) - backAngle);
      let delta = signed >= 0 ? signed : signed + TWO_PI;
      // Точное «назад» из-за округления может прийти как 2π−ε; это тот же ноль.
      if (delta > TWO_PI - NODE_TIE_ANGLE) delta = 0;
      return { out, delta };
    });
    let minDelta = Infinity;
    for (const item of scored) if (item.delta < minDelta) minDelta = item.delta;
    const tied = scored.filter(
      (item) => item.delta <= minDelta + NODE_TIE_ANGLE,
    );
    let chosen: number;
    if (tied.length === 1) {
      chosen = tied[0].out;
    } else {
      // Одинаковое начальное направление: при повороте по часовой стрелке
      // первой встречается кривая, сильнее загибающая по часовой (большая
      // знаковая кривизна). Равная кривизна — локально неразличимые ветви.
      const ranked = tied
        .map((item) => ({ out: item.out, curvature: curvatureOf(item.out) }))
        .sort((a, b) => b.curvature - a.curvature || a.out - b.out);
      if (
        Math.abs(ranked[0].curvature - ranked[1].curvature) <= CURVATURE_TIE
      ) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `узел ${node}: кандидаты с равными касательной и кривизной`,
        };
      }
      chosen = ranked[0].out;
    }
    nextEdge[edge] = chosen;
  }

  // Выбор продолжения обязан быть биекцией: каждое исходящее ребро —
  // продолжение ровно одного входящего. Иначе граница не замкнута в кольца.
  const predecessor = new Array<number>(edges.length).fill(-1);
  for (let edge = 0; edge < edges.length; edge += 1) {
    const target = nextEdge[edge];
    if (predecessor[target] !== -1) {
      return {
        ok: false,
        reason: 'open-loop',
        message: `ребро ${target} выбрано продолжением дважды (${predecessor[target]} и ${edge})`,
      };
    }
    predecessor[target] = edge;
  }
  for (let edge = 0; edge < edges.length; edge += 1) {
    if (predecessor[edge] === -1) {
      return {
        ok: false,
        reason: 'open-loop',
        message: `у ребра ${edge} нет предшественника: граница не замкнута`,
      };
    }
  }

  const visited = new Array<boolean>(edges.length).fill(false);
  const loops: CurveLoop[] = [];
  for (let start = 0; start < edges.length; start += 1) {
    if (visited[start]) continue;
    const walk: number[] = [];
    let current = start;
    while (!visited[current]) {
      visited[current] = true;
      walk.push(current);
      current = nextEdge[current];
    }
    if (current !== start) {
      return {
        ok: false,
        reason: 'open-loop',
        message: 'обход не замкнулся в начальное ребро',
      };
    }
    const walkSegments = walk.map((edge) => edges[edge].segment);
    if (!segmentsAreContinuous(walkSegments)) {
      return {
        ok: false,
        reason: 'open-loop',
        message: 'концы соседних рёбер обхода не стыкуются',
      };
    }
    for (const simpleWalk of splitWalkIntoSimpleLoops(walk, edges)) {
      const segments = simpleWalk.map((edge) => edges[edge].segment);
      // Проверяем и замыкание вырезанной петли: пара «последний → первый»
      // в обходе соседней не была.
      if (!segmentsAreContinuous(segments)) {
        return {
          ok: false,
          reason: 'open-loop',
          message: 'концы сегментов вырезанной петли не стыкуются',
        };
      }
      const merged = mergeLoopSegments(segments);
      if (!segmentsAreContinuous(merged)) {
        return {
          ok: false,
          reason: 'open-loop',
          message: 'стык сегментов нарушился после слияния',
        };
      }
      loops.push({ segments: merged });
    }
  }
  return { ok: true, loops };
}

// ─── Вложенность ────────────────────────────────────────────────────────────

/**
 * Вложенность петель в компоненты. Для каждой петли берётся внутренняя точка
 * (loopInteriorPoint), и для каждой другой петли проверяется, лежит ли она
 * внутри (pointInLoop, evenodd). Глубина = число содержащих петель; чётная
 * глубина — внешняя петля компоненты, её непосредственные нечётные дети —
 * дырки; чётные петли внутри дырок становятся отдельными компонентами-
 * островами. Родитель — содержащая петля с максимальной глубиной.
 *
 * Невязки трактуются как отказ: внутренняя точка вплотную к чужой петле,
 * взаимное вложение, выход петли за bbox содержащей, нетранзитивность
 * вложенности. Для корректных простых непересекающихся петель этого не бывает;
 * отказ лучше молчаливо неверной иерархии. Порядок компонент и дырок —
 * по bbox, затем по началу первого сегмента.
 */
export function nestLoops(
  loops: CurveLoop[],
): { ok: true; components: CurveComponent[] } | CurveFailure {
  const count = loops.length;
  if (count === 0) return { ok: true, components: [] };

  interface LoopInfo {
    segments: CurveSegment[];
    interior: ScenePoint;
    bounds: CurveBounds;
    signedArea: number;
  }
  const infos: LoopInfo[] = [];
  for (let index = 0; index < count; index += 1) {
    const segments = loops[index].segments;
    const bounds = curveBoundsOfSegments(segments);
    const interior = loopInteriorPoint(segments);
    if (!bounds || !interior) {
      return {
        ok: false,
        reason: 'numeric',
        message: `петля ${index}: не удалось найти внутреннюю точку`,
      };
    }
    infos.push({
      segments,
      interior,
      bounds,
      signedArea: curveLoopSignedArea(segments),
    });
  }

  // contains[i][j] — внутренняя точка петли i лежит внутри петли j.
  const contains: boolean[][] = Array.from({ length: count }, () =>
    new Array<boolean>(count).fill(false),
  );
  for (let i = 0; i < count; i += 1) {
    const point = infos[i].interior;
    for (let j = 0; j < count; j += 1) {
      if (i === j) continue;
      const bounds = infos[j].bounds;
      // Вне bbox (с запасом) петли j нет ни её внутренности, ни границы.
      if (
        point.x < bounds.minX - NEAR_LOOP_EPS ||
        point.x > bounds.maxX + NEAR_LOOP_EPS ||
        point.y < bounds.minY - NEAR_LOOP_EPS ||
        point.y > bounds.maxY + NEAR_LOOP_EPS
      ) {
        continue;
      }
      const distance = distanceToLoop(
        point,
        infos[j].segments,
        2 * NEAR_LOOP_EPS,
      );
      if (distance <= NEAR_LOOP_EPS) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `внутренняя точка петли ${i} лежит вплотную к петле ${j}`,
        };
      }
      contains[i][j] = pointInLoop(point, infos[j].segments);
    }
  }

  // Структурные проверки вложенности: антисимметрия, bbox-согласованность и
  // транзитивность. Нарушение означает пересекающиеся/битые петли.
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      if (contains[i][j] && contains[j][i]) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `петли ${i} и ${j} взаимно содержат внутренние точки`,
        };
      }
      if (contains[i][j] && !boundsContain(infos[j].bounds, infos[i].bounds)) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `петля ${i} выходит за bbox содержащей петли ${j}`,
        };
      }
      if (contains[j][i] && !boundsContain(infos[i].bounds, infos[j].bounds)) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `петля ${j} выходит за bbox содержащей петли ${i}`,
        };
      }
    }
  }
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      if (i === j || !contains[i][j]) continue;
      for (let k = 0; k < count; k += 1) {
        if (k === i || k === j || !contains[j][k]) continue;
        if (!contains[i][k]) {
          return {
            ok: false,
            reason: 'ambiguous',
            message: `вложенность нетранзитивна: ${i} в ${j}, ${j} в ${k}, но ${i} не в ${k}`,
          };
        }
      }
    }
  }

  const depth = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) if (contains[i][j]) depth[i] += 1;
  }
  const parent = new Array<number>(count).fill(-1);
  for (let i = 0; i < count; i += 1) {
    const containers: number[] = [];
    for (let j = 0; j < count; j += 1) if (contains[i][j]) containers.push(j);
    if (containers.length === 0) continue;
    let candidate = containers[0];
    for (const j of containers) {
      if (depth[j] > depth[candidate]) candidate = j;
    }
    // Ближайшая содержащая петля обязана содержать все остальные содержащие
    // и иметь глубину на единицу меньше; иначе иерархия не дерево.
    for (const j of containers) {
      if (j !== candidate && !contains[candidate][j]) {
        return {
          ok: false,
          reason: 'ambiguous',
          message: `петля ${i}: содержащие петли ${candidate} и ${j} не вложены друг в друга`,
        };
      }
    }
    if (depth[candidate] !== depth[i] - 1) {
      return {
        ok: false,
        reason: 'ambiguous',
        message: `петля ${i}: глубина родителя ${depth[candidate]} не согласована с глубиной ${depth[i]}`,
      };
    }
    parent[i] = candidate;
  }

  const firstStart = infos.map((info) => segmentStart(info.segments[0]));
  const order = infos
    .map((_, index) => index)
    .sort((a, b) => {
      const boxA = infos[a].bounds;
      const boxB = infos[b].bounds;
      return (
        boxA.minX - boxB.minX ||
        boxA.minY - boxB.minY ||
        boxA.maxX - boxB.maxX ||
        boxA.maxY - boxB.maxY ||
        firstStart[a].x - firstStart[b].x ||
        firstStart[a].y - firstStart[b].y ||
        a - b
      );
    });

  const components: CurveComponent[] = [];
  for (const index of order) {
    if (depth[index] % 2 !== 0) continue;
    const holes: CurveLoop[] = [];
    for (const child of order) {
      if (parent[child] !== index) continue;
      holes.push({
        segments: orientLoop(
          infos[child].segments,
          infos[child].signedArea,
          depth[child],
        ),
      });
    }
    components.push({
      outer: {
        segments: orientLoop(
          infos[index].segments,
          infos[index].signedArea,
          depth[index],
        ),
      },
      holes,
    });
  }
  return { ok: true, components };
}
