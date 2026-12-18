import {
  clampScenePoint,
  primitiveBounds,
  SCENE_LIMITS,
  type SceneGrid,
  type ScenePoint,
  type ScenePortal,
  type ScenePrimitive,
} from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

/**
 * ─── LANDMARK: ADJACENT DOOR LINKS ─────────────────────────────────────────
 * Чистый план авто-связи соседних сцен локации: по дверям на общей стороне
 * строятся взаимные порталы `A→B` и `B→A`. Модуль не знает React, сети и
 * хранилища — на вход приходят свежие GM-записи и расстановка, на выходе
 * детерминированный план; применение (PATCH сцен с очередью и `If-Match`)
 * остаётся UI-слою.
 *
 * Правила:
 * - сцены — только из одной локации (это гарантирует вызывающий), соседние —
 *   прямоугольники расстановки с зазором 0…1 клетки по одной оси и
 *   перекрытием по другой;
 * - дверь — примитив `role: 'door'` любой формы; «на границе» — её габарит
 *   (а значит, и центр) отстоит от обращённой к соседу стороны сцены не
 *   дальше клетки; на общей стороне она должна лежать внутри перекрытия
 *   сцен;
 * - пара дверей подходит, если их координаты вдоль стороны отличаются не
 *   больше чем на клетку; берётся одна лучшая пара на пару сцен (ближайшая,
 *   при равенстве — меньшая координата вдоль стороны);
 * - пара с ровно одним прямым авто-порталом (`A → B` без подписи),
 *   совпадающим с запланированной точкой двери A, и без обратного не
 *   считается `already-linked`: она доделывается — добавляется только
 *   обратный портал (`complete`), существующий не перезаписывается, не
 *   дублируется и не удаляется; это закрывает односторонний портал после
 *   частичного сбоя;
 * - ручной (подписанный) или несовпадающий портал (другое ребро, цель или
 *   якорь), а также обратный портал или несколько порталов между сценами —
 *   по-прежнему `already-linked`: такие переходы не трогаем; портал в
 *   несоседнюю сцену паре не мешает;
 * - лимит `portalsPerScene`: запас считается с учётом уже запланированных
 *   в этом же прогоне пар; новой паре нужен слот в обеих сценах, а
 *   доделыванию — только в целевой, куда добавляется обратный портал;
 * - повторный запуск на тех же данных не создаёт ничего: целые пары видны
 *   как `already-linked`, а недоделанная после повтора становится целой.
 *
 * Пропуски в отчёт попадают только для соседних пар (несоседние пары и
 * сцены без дверей не являются кандидатами и в отчёт не идут). Причины:
 * `already-linked` — между сценами уже есть портал (в том числе ручной,
 * несовпадающий или обратный); `limit` — у сцены, куда нужен новый портал,
 * нет запаса до `portalsPerScene`; `no-door` — на общей стороне нет дверей
 * хотя бы с одной стороны; `no-match` — двери есть, но ни одна пара не
 * укладывается в допуск вдоль стороны.
 */

/** Допуск «дверь на границе» и «двери напротив друг друга» — одна клетка. */
const DOOR_TOLERANCE = 1;
/** Погрешность сравнения координат: шаг сетки 0.5, центры габаритов точные. */
const EPSILON = 1e-9;

type Side = 'left' | 'right' | 'top' | 'bottom';

interface Rect {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

/** Сцена для планирования: свежая GM-запись и её место на холсте. */
export interface DoorLinkScene {
  id: string;
  grid: SceneGrid;
  /** Левый верхний угол сцены на холсте локации в клетках. */
  placement: { x: number; y: number };
  primitives: readonly ScenePrimitive[];
  /** Текущие порталы сцены из свежей GM-записи. */
  portals?: readonly ScenePortal[];
}

export type DoorLinkSkipReason =
  'already-linked' | 'limit' | 'no-door' | 'no-match';

export interface DoorLinkSkip {
  sourceSceneId: string;
  targetSceneId: string;
  reason: DoorLinkSkipReason;
}

/**
 * `pair` — создать взаимную пару целиком; `complete` — прямой авто-портал
 * уже сохранён в исходной сцене и совпадает с запланированной дверью, нужно
 * добавить только обратный портал.
 */
type DoorLinkMode = 'pair' | 'complete';

/**
 * Пара взаимных порталов: `portal` в исходной сцене, `reversePortal` — в
 * целевой. В режиме `complete` `portal` — существующий прямой портал (его не
 * перезаписываем), а добавляется только `reversePortal`.
 */
export interface DoorLink {
  sourceSceneId: string;
  targetSceneId: string;
  mode: DoorLinkMode;
  portal: ScenePortal;
  reversePortal: ScenePortal;
}

export interface DoorLinkPlan {
  links: DoorLink[];
  skipped: DoorLinkSkip[];
}

interface BoundaryDoor {
  id: string;
  /** Координата центра двери вдоль общей стороны в клетках холста. */
  along: number;
  /** Центр габарита двери в локальных клетках своей сцены. */
  point: ScenePoint;
}

interface Adjacency {
  source: DoorLinkScene;
  target: DoorLinkScene;
  sourceSide: Side;
  targetSide: Side;
  /** Перекрытие сцен вдоль общей стороны в клетках холста (включительно). */
  spanStart: number;
  spanEnd: number;
}

function rectOf(scene: DoorLinkScene): Rect {
  return {
    x: scene.placement.x,
    y: scene.placement.y,
    cols: scene.grid.cols,
    rows: scene.grid.rows,
  };
}

function overlapInterval(
  aStart: number,
  aSize: number,
  bStart: number,
  bSize: number,
): { start: number; end: number } | null {
  const start = Math.max(aStart, bStart);
  const end = Math.min(aStart + aSize, bStart + bSize);
  return end > start ? { start, end } : null;
}

/**
 * Соседство и каноническое направление пары: слева → направо, сверху → вниз.
 * Перекрытие по общей оси обязано быть ненулевым: касание углом не связывает.
 */
function adjacencyOf(a: DoorLinkScene, b: DoorLinkScene): Adjacency | null {
  const ra = rectOf(a);
  const rb = rectOf(b);
  // Горизонтальные соседи: зазор по X 0…1, перекрытие по Y.
  if (ra.x + ra.cols <= rb.x || rb.x + rb.cols <= ra.x) {
    const gap =
      ra.x + ra.cols <= rb.x
        ? rb.x - (ra.x + ra.cols)
        : ra.x - (rb.x + rb.cols);
    const span = overlapInterval(ra.y, ra.rows, rb.y, rb.rows);
    if (gap > DOOR_TOLERANCE || !span) return null;
    const aLeft = ra.x + ra.cols <= rb.x;
    const left = aLeft ? a : b;
    const right = aLeft ? b : a;
    return {
      source: left,
      target: right,
      sourceSide: 'right',
      targetSide: 'left',
      spanStart: span.start,
      spanEnd: span.end,
    };
  }
  // Вертикальные соседи: зазор по Y 0…1, перекрытие по X.
  if (ra.y + ra.rows <= rb.y || rb.y + rb.rows <= ra.y) {
    const gap =
      ra.y + ra.rows <= rb.y
        ? rb.y - (ra.y + ra.rows)
        : ra.y - (rb.y + rb.rows);
    const span = overlapInterval(ra.x, ra.cols, rb.x, rb.cols);
    if (gap > DOOR_TOLERANCE || !span) return null;
    const aTop = ra.y + ra.rows <= rb.y;
    const top = aTop ? a : b;
    const bottom = aTop ? b : a;
    return {
      source: top,
      target: bottom,
      sourceSide: 'bottom',
      targetSide: 'top',
      spanStart: span.start,
      spanEnd: span.end,
    };
  }
  return null;
}

/** Габарит двери доходит до обращённой к соседу стороны не дальше клетки. */
function nearSide(
  grid: Pick<SceneGrid, 'cols' | 'rows'>,
  bounds: { x: number; y: number; w: number; h: number },
  side: Side,
): boolean {
  switch (side) {
    case 'left':
      return bounds.x <= DOOR_TOLERANCE;
    case 'right':
      return grid.cols - (bounds.x + bounds.w) <= DOOR_TOLERANCE;
    case 'top':
      return bounds.y <= DOOR_TOLERANCE;
    case 'bottom':
      return grid.rows - (bounds.y + bounds.h) <= DOOR_TOLERANCE;
  }
}

/** Ось вдоль общей стороны: боковые соседи делят Y, верхние/нижние — X. */
function alongAxis(side: Side): 'x' | 'y' {
  return side === 'left' || side === 'right' ? 'y' : 'x';
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Двери на общей стороне: сначала отбираем двери у стороны своей сцены,
 * затем оставляем только попавшие в перекрытие сцен (координата вдоль
 * стороны — уже в клетках холста).
 */
function commonSideDoors(
  scene: DoorLinkScene,
  side: Side,
  spanStart: number,
  spanEnd: number,
): BoundaryDoor[] {
  const axis = alongAxis(side);
  const offset = scene.placement[axis];
  const doors: BoundaryDoor[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label' || primitive.role !== 'door') continue;
    const bounds = primitiveBounds(primitive);
    if (!nearSide(scene.grid, bounds, side)) continue;
    const point = {
      x: bounds.x + bounds.w / 2,
      y: bounds.y + bounds.h / 2,
    };
    const along = offset + point[axis];
    if (along < spanStart - EPSILON || along > spanEnd + EPSILON) continue;
    doors.push({ id: primitive.id, along, point });
  }
  // Порядок обхода не влияет на выбор, но делает отчёт и отладку стабильными.
  return doors.sort(
    (a, b) => compareNumbers(a.along, b.along) || compareIds(a.id, b.id),
  );
}

function compareNumbers(a: number, b: number): number {
  if (Math.abs(a - b) <= EPSILON) return 0;
  return a < b ? -1 : 1;
}

interface DoorPair {
  source: BoundaryDoor;
  target: BoundaryDoor;
  distance: number;
}

/**
 * Лучшая пара дверей: минимальное расстояние вдоль стороны (в пределах
 * клетки), при равенстве — меньшая координата вдоль стороны, затем
 * стабильные тай-брейки по координатам и id. Каждая дверь участвует не более
 * раза: на пару сцен берётся ровно одна пара.
 */
function bestDoorPair(
  sourceDoors: readonly BoundaryDoor[],
  targetDoors: readonly BoundaryDoor[],
): DoorPair | null {
  let best: DoorPair | null = null;
  for (const source of sourceDoors) {
    for (const target of targetDoors) {
      const distance = Math.abs(source.along - target.along);
      if (distance > DOOR_TOLERANCE + EPSILON) continue;
      const candidate: DoorPair = { source, target, distance };
      if (!best || compareDoorPairs(candidate, best) < 0) best = candidate;
    }
  }
  return best;
}

function compareDoorPairs(a: DoorPair, b: DoorPair): number {
  return (
    compareNumbers(a.distance, b.distance) ||
    compareNumbers(
      Math.min(a.source.along, a.target.along),
      Math.min(b.source.along, b.target.along),
    ) ||
    compareNumbers(
      Math.max(a.source.along, a.target.along),
      Math.max(b.source.along, b.target.along),
    ) ||
    compareNumbers(a.source.along, b.source.along) ||
    compareNumbers(a.target.along, b.target.along) ||
    compareIds(a.source.id, b.source.id) ||
    compareIds(a.target.id, b.target.id)
  );
}

/** Пространственный порядок пар: сверху вниз, слева направо, затем по id. */
function compareAdjacencies(a: Adjacency, b: Adjacency): number {
  return (
    compareNumbers(a.source.placement.y, b.source.placement.y) ||
    compareNumbers(a.source.placement.x, b.source.placement.x) ||
    compareNumbers(a.target.placement.y, b.target.placement.y) ||
    compareNumbers(a.target.placement.x, b.target.placement.x) ||
    compareIds(a.source.id, b.source.id) ||
    compareIds(a.target.id, b.target.id)
  );
}

/** Порталы сцены, ведущие в указанную сцену. */
function portalsTo(
  portalsByScene: ReadonlyMap<string, readonly ScenePortal[]>,
  sceneId: string,
  targetId: string,
): ScenePortal[] {
  return (portalsByScene.get(sceneId) ?? []).filter(
    (portal) => portal.targetSceneId === targetId,
  );
}

/**
 * Прямой портал уже сохранён на запланированной точке двери: тот же якорь,
 * та же цель и нет подписи. Авто-связь создаёт порталы без `label`, поэтому
 * подписанный ручной портал (даже в точке двери) и портал в другой точке,
 * на другое ребро или в другую сцену не совпадают и остаются `already-linked`.
 */
function matchesForwardPortal(
  portal: ScenePortal,
  targetSceneId: string,
  point: ScenePoint,
): boolean {
  return (
    portal.label === undefined &&
    portal.targetSceneId === targetSceneId &&
    Math.abs(portal.x - point.x) <= EPSILON &&
    Math.abs(portal.y - point.y) <= EPSILON
  );
}

/**
 * Точки порталов по лучшей паре дверей на общей стороне; `no-door`/`no-match`
 * — причины, по которым пару нельзя ни создать, ни доделать.
 */
function doorLinkPoints(
  adjacency: Adjacency,
):
  | { sourcePoint: ScenePoint; targetPoint: ScenePoint }
  | 'no-door'
  | 'no-match' {
  const { source, target } = adjacency;
  const sourceDoors = commonSideDoors(
    source,
    adjacency.sourceSide,
    adjacency.spanStart,
    adjacency.spanEnd,
  );
  const targetDoors = commonSideDoors(
    target,
    adjacency.targetSide,
    adjacency.spanStart,
    adjacency.spanEnd,
  );
  if (sourceDoors.length === 0 || targetDoors.length === 0) return 'no-door';
  const pair = bestDoorPair(sourceDoors, targetDoors);
  if (!pair) return 'no-match';
  return {
    sourcePoint: clampScenePoint(pair.source.point, source.grid),
    targetPoint: clampScenePoint(pair.target.point, target.grid),
  };
}

function collectAdjacencies(scenes: readonly DoorLinkScene[]): Adjacency[] {
  const pairs: Adjacency[] = [];
  for (let i = 0; i < scenes.length; i += 1) {
    for (let j = i + 1; j < scenes.length; j += 1) {
      const adjacency = adjacencyOf(scenes[i], scenes[j]);
      if (adjacency) pairs.push(adjacency);
    }
  }
  return pairs.sort(compareAdjacencies);
}

/**
 * Запланировать взаимные порталы для соседних сцен с дверями на общей
 * стороне. Вход не мутируется; порядок `links`/`skipped` детерминирован и не
 * зависит от порядка сцен во входном массиве.
 */
export function planAdjacentDoorLinks(
  scenes: readonly DoorLinkScene[],
): DoorLinkPlan {
  const links: DoorLink[] = [];
  const skipped: DoorLinkSkip[] = [];
  const limit = SCENE_LIMITS.portalsPerScene;

  const portalsByScene = new Map<string, readonly ScenePortal[]>();
  const portalCount = new Map<string, number>();
  const takenPortalIds = new Set<string>();
  for (const scene of scenes) {
    const portals = scene.portals ?? [];
    portalsByScene.set(scene.id, portals);
    portalCount.set(scene.id, portals.length);
    for (const portal of portals) takenPortalIds.add(portal.id);
  }

  const allocatePortalId = (): string => {
    let id = newPortalId();
    while (takenPortalIds.has(id)) id = newPortalId();
    takenPortalIds.add(id);
    return id;
  };

  for (const adjacency of collectAdjacencies(scenes)) {
    const { source, target } = adjacency;
    const skip = (reason: DoorLinkSkipReason): void => {
      skipped.push({
        sourceSceneId: source.id,
        targetSceneId: target.id,
        reason,
      });
    };

    const forward = portalsTo(portalsByScene, source.id, target.id);
    const reverse = portalsTo(portalsByScene, target.id, source.id);
    const between = forward.length + reverse.length;

    // Обратный, ручной/несовпадающий или не единственный портал — не трогаем:
    // в отчёте такая пара по-прежнему `already-linked`.
    if (between >= 2 || reverse.length > 0) {
      skip('already-linked');
      continue;
    }

    if (between === 1) {
      // Ровно один прямой портал: доделываем обратную сторону, только если он
      // стоит на запланированной точке двери (тот же якорь и та же цель).
      const existing = forward[0];
      const points = doorLinkPoints(adjacency);
      if (
        typeof points === 'string' ||
        !matchesForwardPortal(existing, target.id, points.sourcePoint)
      ) {
        skip('already-linked');
        continue;
      }
      // Доделывание добавляет портал только в целевую сцену, поэтому запас
      // нужен лишь ей; исходная сцена уже хранит существующий портал.
      const targetCount = portalCount.get(target.id) ?? 0;
      if (targetCount >= limit) {
        skip('limit');
        continue;
      }
      links.push({
        sourceSceneId: source.id,
        targetSceneId: target.id,
        mode: 'complete',
        portal: { ...existing },
        reversePortal: {
          id: allocatePortalId(),
          targetSceneId: source.id,
          x: points.targetPoint.x,
          y: points.targetPoint.y,
        },
      });
      portalCount.set(target.id, targetCount + 1);
      continue;
    }

    // Новая взаимная пара: причина в отчёте — сначала нехватка места (как и
    // раньше), затем отсутствие дверей или их несовпадение.
    const sourceCount = portalCount.get(source.id) ?? 0;
    const targetCount = portalCount.get(target.id) ?? 0;
    if (sourceCount >= limit || targetCount >= limit) {
      skip('limit');
      continue;
    }
    const points = doorLinkPoints(adjacency);
    if (typeof points === 'string') {
      skip(points);
      continue;
    }

    links.push({
      sourceSceneId: source.id,
      targetSceneId: target.id,
      mode: 'pair',
      portal: {
        id: allocatePortalId(),
        targetSceneId: target.id,
        x: points.sourcePoint.x,
        y: points.sourcePoint.y,
      },
      reversePortal: {
        id: allocatePortalId(),
        targetSceneId: source.id,
        x: points.targetPoint.x,
        y: points.targetPoint.y,
      },
    });
    portalCount.set(source.id, sourceCount + 1);
    portalCount.set(target.id, targetCount + 1);
  }

  return { links, skipped };
}
