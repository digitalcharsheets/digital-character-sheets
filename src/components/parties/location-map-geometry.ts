import type { ScenePortal } from '@/lib/scene';

/**
 * ─── LANDMARK: LOCATION MAP GEOMETRY ──────────────────────────────────────
 * Чистая геометрия сборки локации: всё считается в клетках холста, а не в
 * пикселях, поэтому результат одинаков при любом зуме и в unit-тестах.
 *
 * Холст фиксированный (`location.cols × location.rows`), сцена — плитка
 * своего размера (`scene.grid.cols × scene.grid.rows`) в целых клетках.
 * Модуль не знает React и сеть: LocationMap только рисует то, что здесь
 * посчитано, а `use-scene-placement-actions` применяет раскладку.
 */

export interface CanvasSize {
  cols: number;
  rows: number;
}

export interface GridRect {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

export interface PlacedRect extends GridRect {
  sceneId: string;
}

export interface MapPlacement {
  sceneId: string;
  x: number;
  y: number;
}

export interface PortalMapScene {
  id: string;
  name: string;
  grid: { cols: number; rows: number };
}

/** Магнит срабатывает, когда плитка ближе одной клетки к краю соседа/холста. */
export const SNAP_DISTANCE_CELLS = 1;

export function rectsOverlap(a: GridRect, b: GridRect): boolean {
  return (
    a.x < b.x + b.cols &&
    b.x < a.x + a.cols &&
    a.y < b.y + b.rows &&
    b.y < a.y + a.rows
  );
}

/** Первая сцена, которая пересечётся с перемещаемой; `null` — клетка свободна. */
export function findPlacementBlocker(
  rects: readonly PlacedRect[],
  moving: PlacedRect,
): string | null {
  for (const rect of rects) {
    if (rect.sceneId === moving.sceneId) continue;
    if (rectsOverlap(rect, moving)) return rect.sceneId;
  }
  return null;
}

/**
 * Вписать холст в прямоугольник с сохранением пропорций: карточка локации
 * фиксирована 16:10, а холст 48×32 или 72×48 — 3:2, поэтому карта вписывается
 * по высоте и центрируется, а не растягивается.
 */
export function fitCanvasRect(
  canvas: CanvasSize,
  box: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  if (
    canvas.cols <= 0 ||
    canvas.rows <= 0 ||
    box.width <= 0 ||
    box.height <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = Math.min(box.width / canvas.cols, box.height / canvas.rows);
  const width = canvas.cols * scale;
  const height = canvas.rows * scale;
  return {
    x: (box.width - width) / 2,
    y: (box.height - height) / 2,
    width,
    height,
  };
}

/** Положение плитки в процентах холста: сцена позиционируется от холста, не от bbox. */
export function canvasTilePercent(
  rect: GridRect,
  canvas: CanvasSize,
): { left: number; top: number; width: number; height: number } {
  if (canvas.cols <= 0 || canvas.rows <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  return {
    left: (rect.x / canvas.cols) * 100,
    top: (rect.y / canvas.rows) * 100,
    width: (rect.cols / canvas.cols) * 100,
    height: (rect.rows / canvas.rows) * 100,
  };
}

interface AxisTarget {
  value: number;
  /** Координата направляющей: граница стыка или выравнивания. */
  guide: number;
  /**
   * 0 — стык с соседом, 1 — выравнивание по краю соседа, 2 — край холста.
   * При равной позиции предпочитаем стык: он информативнее границы холста,
   * которая и так видна рамкой.
   */
  priority: number;
}

function axisTargets(
  size: number,
  others: readonly PlacedRect[],
  bounds: number,
  axis: 'x' | 'y',
): AxisTarget[] {
  const targets: AxisTarget[] = [
    { value: 0, guide: 0, priority: 2 },
    { value: bounds - size, guide: bounds, priority: 2 },
  ];
  for (const other of others) {
    const start = axis === 'x' ? other.x : other.y;
    const span = axis === 'x' ? other.cols : other.rows;
    targets.push(
      // Плитка встаёт вплотную справа/снизу от соседа.
      { value: start + span, guide: start + span, priority: 0 },
      // ...или вплотную слева/сверху.
      { value: start - size, guide: start, priority: 0 },
      // Выравнивание начала и конца: общая линия без стыка.
      { value: start, guide: start, priority: 1 },
      { value: start + span - size, guide: start + span, priority: 1 },
    );
  }
  const inBounds = targets.filter(
    (target) => target.value >= 0 && target.value <= bounds - size,
  );
  // Одинаковые позиции от разных соседей не различаются; оставляем самый
  // «сильный» магнит (стык важнее выравнивания), чтобы направляющая не мигала.
  const unique = new Map<number, AxisTarget>();
  for (const target of inBounds) {
    const existing = unique.get(target.value);
    if (
      !existing ||
      target.priority < existing.priority ||
      (target.priority === existing.priority && target.guide < existing.guide)
    ) {
      unique.set(target.value, target);
    }
  }
  return [...unique.values()].sort(
    (a, b) => a.value - b.value || a.priority - b.priority,
  );
}

function snapAxis(
  raw: number,
  size: number,
  others: readonly PlacedRect[],
  bounds: number,
  threshold: number,
  axis: 'x' | 'y',
): { value: number; snapped: boolean; guide: number | null } {
  const max = Math.max(0, bounds - size);
  const clamped = Math.min(max, Math.max(0, raw));
  let best: { target: AxisTarget; distance: number } | null = null;
  for (const target of axisTargets(size, others, bounds, axis)) {
    const distance = Math.abs(clamped - target.value);
    if (distance > threshold) continue;
    if (
      !best ||
      distance < best.distance - 1e-9 ||
      (Math.abs(distance - best.distance) <= 1e-9 &&
        target.priority < best.target.priority) ||
      (Math.abs(distance - best.distance) <= 1e-9 &&
        target.priority === best.target.priority &&
        target.guide < best.target.guide)
    ) {
      best = { target, distance };
    }
  }
  if (best) {
    return {
      value: best.target.value,
      snapped: true,
      guide: best.target.guide,
    };
  }
  return {
    value: Math.min(max, Math.max(0, Math.round(clamped))),
    snapped: false,
    guide: null,
  };
}

function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Соседи, с которыми плитка стыкуется краем (для подсветки стыка). */
function touchingNeighbours(
  moving: PlacedRect,
  others: readonly PlacedRect[],
): string[] {
  const touching: string[] = [];
  for (const other of others) {
    if (other.sceneId === moving.sceneId) continue;
    const verticalContact =
      (moving.x + moving.cols === other.x ||
        other.x + other.cols === moving.x) &&
      rangesOverlap(
        moving.y,
        moving.y + moving.rows,
        other.y,
        other.y + other.rows,
      );
    const horizontalContact =
      (moving.y + moving.rows === other.y ||
        other.y + other.rows === moving.y) &&
      rangesOverlap(
        moving.x,
        moving.x + moving.cols,
        other.x,
        other.x + other.cols,
      );
    if (verticalContact || horizontalContact) touching.push(other.sceneId);
  }
  return touching;
}

export interface SnapResult {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
  /** Вертикальная направляющая в клетках холста (граница стыка/выравнивания). */
  guideX: number | null;
  /** Горизонтальная направляющая в клетках холста. */
  guideY: number | null;
  /** Сцены, с которыми плитка стыкуется после привязки. */
  touching: string[];
}

/**
 * Привязка перетаскиваемой плитки: сначала магнит к краям холста и соседей
 * (в пределах `threshold` клеток), затем округление до целой клетки. Возвращает
 * и позицию, и направляющие, и соседей для подсветки стыка. Наложение здесь
 * не запрещается: карта показывает его красным призраком и не коммитит.
 */
export function snapPlacement({
  rawX,
  rawY,
  moving,
  others,
  canvas,
  threshold = SNAP_DISTANCE_CELLS,
}: {
  rawX: number;
  rawY: number;
  moving: { sceneId: string; cols: number; rows: number };
  others: readonly PlacedRect[];
  canvas: CanvasSize;
  threshold?: number;
}): SnapResult {
  const neighbours = others.filter((rect) => rect.sceneId !== moving.sceneId);
  const snappedX = snapAxis(
    rawX,
    moving.cols,
    neighbours,
    canvas.cols,
    threshold,
    'x',
  );
  const snappedY = snapAxis(
    rawY,
    moving.rows,
    neighbours,
    canvas.rows,
    threshold,
    'y',
  );
  const rect: PlacedRect = {
    sceneId: moving.sceneId,
    x: snappedX.value,
    y: snappedY.value,
    cols: moving.cols,
    rows: moving.rows,
  };
  return {
    x: snappedX.value,
    y: snappedY.value,
    snappedX: snappedX.snapped,
    snappedY: snappedY.snapped,
    guideX: snappedX.guide,
    guideY: snappedY.guide,
    touching: touchingNeighbours(rect, neighbours),
  };
}

export type AutoArrangeMode = 'grid' | 'row' | 'column';

export interface AutoArrangeScene extends PlacedRect {
  /** Позиция в `location.scenes`: стабильный тай-брейк для одинаковых y/x. */
  order: number;
}

export interface AutoArrangePlacement {
  sceneId: string;
  x: number;
  y: number;
}

export type AutoArrangeResult =
  | { ok: true; placements: AutoArrangePlacement[] }
  | {
      ok: false;
      reason: 'no_space';
      canvas: CanvasSize;
      needCols: number;
      needRows: number;
    };

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function prefixSums(values: readonly number[]): number[] {
  const offsets: number[] = [];
  let running = 0;
  for (const value of values) {
    offsets.push(running);
    running += value;
  }
  return offsets;
}

/**
 * Авто-раскладка сцен в холст. Порядок — текущий визуальный (сверху вниз,
 * слева направо): мастер видит, что верхняя левая сцена остаётся первой.
 *
 * `grid` — колонки по ширине самой широкой сцены (для 24×16 на холсте 48×32
 * это две колонки); `row` — одна строка; `column` — одна колонка. Если
 * упаковка не влезает в холст, возвращается `needCols`/`needRows`, чтобы UI
 * показал понятное сообщение и не трогал текущую раскладку.
 */
export function autoArrange(
  mode: AutoArrangeMode,
  scenes: readonly AutoArrangeScene[],
  canvas: CanvasSize,
): AutoArrangeResult {
  if (scenes.length === 0) return { ok: true, placements: [] };
  const ordered = [...scenes].sort(
    (a, b) => a.y - b.y || a.x - b.x || a.order - b.order,
  );

  if (mode === 'row') {
    let x = 0;
    const placements = ordered.map((scene) => {
      const placement = { sceneId: scene.sceneId, x, y: 0 };
      x += scene.cols;
      return placement;
    });
    const needCols = x;
    const needRows = Math.max(...ordered.map((scene) => scene.rows));
    if (needCols > canvas.cols || needRows > canvas.rows) {
      return { ok: false, reason: 'no_space', canvas, needCols, needRows };
    }
    return { ok: true, placements };
  }

  if (mode === 'column') {
    let y = 0;
    const placements = ordered.map((scene) => {
      const placement = { sceneId: scene.sceneId, x: 0, y };
      y += scene.rows;
      return placement;
    });
    const needCols = Math.max(...ordered.map((scene) => scene.cols));
    const needRows = y;
    if (needCols > canvas.cols || needRows > canvas.rows) {
      return { ok: false, reason: 'no_space', canvas, needCols, needRows };
    }
    return { ok: true, placements };
  }

  const widest = Math.max(...ordered.map((scene) => scene.cols));
  const columns = Math.max(
    1,
    Math.min(4, Math.floor(canvas.cols / Math.max(1, widest))),
  );
  const rowCount = Math.ceil(ordered.length / columns);
  const colWidths = new Array<number>(columns).fill(0);
  const rowHeights = new Array<number>(rowCount).fill(0);
  ordered.forEach((scene, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    colWidths[column] = Math.max(colWidths[column], scene.cols);
    rowHeights[row] = Math.max(rowHeights[row], scene.rows);
  });
  const colX = prefixSums(colWidths);
  const rowY = prefixSums(rowHeights);
  const placements = ordered.map((scene, index) => ({
    sceneId: scene.sceneId,
    x: colX[index % columns],
    y: rowY[Math.floor(index / columns)],
  }));
  const needCols = sum(colWidths);
  const needRows = sum(rowHeights);
  if (needCols > canvas.cols || needRows > canvas.rows) {
    return { ok: false, reason: 'no_space', canvas, needCols, needRows };
  }
  return { ok: true, placements };
}

export interface PlacementMove {
  sceneId: string;
  x: number;
  y: number;
}

function findFreeSpot(
  occupied: readonly PlacedRect[],
  size: { cols: number; rows: number },
  canvas: CanvasSize,
  avoid: readonly GridRect[],
): { x: number; y: number } | null {
  const maxX = canvas.cols - size.cols;
  const maxY = canvas.rows - size.rows;
  if (maxX < 0 || maxY < 0) return null;
  let fallback: { x: number; y: number } | null = null;
  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      const candidate: GridRect = { x, y, cols: size.cols, rows: size.rows };
      if (occupied.some((rect) => rectsOverlap(rect, candidate))) continue;
      if (avoid.some((rect) => rectsOverlap(rect, candidate))) {
        fallback ??= { x, y };
        continue;
      }
      return { x, y };
    }
  }
  return fallback;
}

/**
 * План переноса сцен из текущих позиций в целевые: сервер принимает только
 * по одной сцене за запрос и проверяет раскладку после каждого, поэтому
 * сцену, чья цель ещё занята, приходится сначала парковать в свободную
 * клетку. Возвращает последовательность допустимых шагов или `null`, если
 * холст забит настолько, что перестановка невозможна без временного места
 * (тогда UI показывает ошибку и не отправляет ни одного PATCH).
 */
export function planPlacementMoves(
  current: readonly PlacedRect[],
  targets: ReadonlyMap<string, { x: number; y: number }>,
  canvas: CanvasSize,
): PlacementMove[] | null {
  if (current.length === 0) return [];
  const state = new Map<string, PlacedRect>(
    current.map((rect) => [rect.sceneId, { ...rect }]),
  );
  const targetRects: PlacedRect[] = [];
  for (const rect of current) {
    const target = targets.get(rect.sceneId);
    if (!target) return null;
    if (
      target.x < 0 ||
      target.y < 0 ||
      target.x + rect.cols > canvas.cols ||
      target.y + rect.rows > canvas.rows
    ) {
      return null;
    }
    targetRects.push({
      sceneId: rect.sceneId,
      x: target.x,
      y: target.y,
      cols: rect.cols,
      rows: rect.rows,
    });
  }
  for (let i = 0; i < targetRects.length; i += 1) {
    for (let j = i + 1; j < targetRects.length; j += 1) {
      if (rectsOverlap(targetRects[i], targetRects[j])) return null;
    }
  }

  const targetOf = (sceneId: string) => targets.get(sceneId)!;
  const isAtTarget = (rect: PlacedRect): boolean => {
    const target = targetOf(rect.sceneId);
    return rect.x === target.x && rect.y === target.y;
  };
  const moves: PlacementMove[] = [];
  const maxMoves = current.length * 6 + 12;

  for (let step = 0; step < maxMoves; step += 1) {
    const pending = [...state.values()].filter((rect) => !isAtTarget(rect));
    if (pending.length === 0) return moves;

    // Прямой ход: целевая клетка уже свободна.
    let direct: PlacedRect | null = null;
    for (const rect of pending) {
      const target = targetOf(rect.sceneId);
      const candidate: PlacedRect = { ...rect, x: target.x, y: target.y };
      const blocked = [...state.values()].some(
        (other) =>
          other.sceneId !== rect.sceneId && rectsOverlap(other, candidate),
      );
      if (!blocked) {
        direct = rect;
        break;
      }
    }
    if (direct) {
      const target = targetOf(direct.sceneId);
      moves.push({ sceneId: direct.sceneId, x: target.x, y: target.y });
      state.set(direct.sceneId, { ...direct, x: target.x, y: target.y });
      continue;
    }

    // Все цели заняты: паркуем одну сцену в свободную клетку, по возможности
    // не на чужую целевую (иначе цикл может не сойтись).
    let parked = false;
    for (const rect of pending) {
      const occupied = [...state.values()].filter(
        (other) => other.sceneId !== rect.sceneId,
      );
      const avoid = pending
        .filter((other) => other.sceneId !== rect.sceneId)
        .map((other) => {
          const target = targetOf(other.sceneId);
          return { ...other, x: target.x, y: target.y };
        });
      const spot = findFreeSpot(occupied, rect, canvas, avoid);
      if (!spot || (spot.x === rect.x && spot.y === rect.y)) continue;
      moves.push({ sceneId: rect.sceneId, x: spot.x, y: spot.y });
      state.set(rect.sceneId, { ...rect, x: spot.x, y: spot.y });
      parked = true;
      break;
    }
    if (!parked) return null;
  }
  return null;
}

export interface PortalListEntry {
  portal: ScenePortal;
  sourceSceneId: string;
  sourceName: string;
  targetSceneId: string;
  targetName: string | null;
  x: number;
  y: number;
}

/**
 * Все переходы локации в порядке расстановки сцен и порядке порталов внутри
 * сцены. Цель может отсутствовать в списке (устаревший снимок) — тогда
 * `targetName` равен `null`, а карта такую стрелку не рисует.
 */
export function listLocationPortals({
  placements,
  scenes,
  portalsByScene,
}: {
  placements: readonly MapPlacement[];
  scenes: readonly PortalMapScene[];
  portalsByScene: ReadonlyMap<string, readonly ScenePortal[]>;
}): PortalListEntry[] {
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const entries: PortalListEntry[] = [];
  for (const placement of placements) {
    const source = sceneById.get(placement.sceneId);
    const portals = portalsByScene.get(placement.sceneId) ?? [];
    if (!source) continue;
    for (const portal of portals) {
      const target = sceneById.get(portal.targetSceneId);
      entries.push({
        portal,
        sourceSceneId: source.id,
        sourceName: source.name,
        targetSceneId: portal.targetSceneId,
        targetName: target?.name ?? null,
        x: portal.x,
        y: portal.y,
      });
    }
  }
  return entries;
}

export interface PortalLinkPoint {
  x: number;
  y: number;
}

export interface PortalLink {
  portalId: string;
  sourceSceneId: string;
  targetSceneId: string;
  label: string | null;
  /** Точка портала в клетках холста: `placement + portal.x/y`. */
  from: PortalLinkPoint;
  /** Точка на границе целевой плитки, куда упирается стрелка. */
  to: PortalLinkPoint;
  control: PortalLinkPoint;
  /** Середина кривой: там подпись перехода. */
  labelAt: PortalLinkPoint;
  path: string;
  /** Треугольник наконечника: остриё, левое и правое крылья. */
  arrow: [PortalLinkPoint, PortalLinkPoint, PortalLinkPoint];
}

/**
 * Курсор → клетки холста с учётом зума и панорамы. Мир карты масштабируется
 * вокруг центра (`transformOrigin: center`), поэтому обратное преобразование:
 * `p = center + (offset - center - pan) / zoom`.
 */
export function mapClientPointToCanvas(
  point: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
  view: { zoom: number; panX: number; panY: number },
  canvas: CanvasSize,
): PortalLinkPoint {
  if (rect.width <= 0 || rect.height <= 0 || view.zoom <= 0)
    return { x: 0, y: 0 };
  const x =
    rect.width / 2 +
    (point.clientX - rect.left - rect.width / 2 - view.panX) / view.zoom;
  const y =
    rect.height / 2 +
    (point.clientY - rect.top - rect.height / 2 - view.panY) / view.zoom;
  return {
    x: (x / rect.width) * canvas.cols,
    y: (y / rect.height) * canvas.rows,
  };
}

/** Точка портала зажата в сетку исходной сцены: 0…cols / 0…rows. */
export function clampPortalLocalPoint(
  x: number,
  y: number,
  grid: { cols: number; rows: number },
): PortalLinkPoint {
  return {
    x: Math.min(Math.max(0, x), grid.cols),
    y: Math.min(Math.max(0, y), grid.rows),
  };
}

/** Шаг портала — 0.5 клетки: как хранит `ScenePortal` и ждёт PATCH сцены. */
export function snapPortalPoint(x: number, y: number): PortalLinkPoint {
  const snap = (value: number) => {
    const rounded = Math.round(value * 2) / 2;
    return rounded === 0 ? 0 : rounded;
  };
  return { x: snap(x), y: snap(y) };
}

export function quadPoint(
  from: PortalLinkPoint,
  control: PortalLinkPoint,
  to: PortalLinkPoint,
  t: number,
): PortalLinkPoint {
  const a = (1 - t) * (1 - t);
  const b = 2 * (1 - t) * t;
  const c = t * t;
  return {
    x: a * from.x + b * control.x + c * to.x,
    y: a * from.y + b * control.y + c * to.y,
  };
}

/** Точка на границе прямоугольника по направлению к `toward` (вне плитки). */
function edgePointToward(
  rect: GridRect,
  toward: PortalLinkPoint,
): PortalLinkPoint {
  const cx = rect.x + rect.cols / 2;
  const cy = rect.y + rect.rows / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  let t = 1;
  if (dx !== 0) t = Math.min(t, rect.cols / 2 / Math.abs(dx));
  if (dy !== 0) t = Math.min(t, rect.rows / 2 / Math.abs(dy));
  return { x: cx + dx * t, y: cy + dy * t };
}

function normalize(dx: number, dy: number): PortalLinkPoint {
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x: 0, y: 0 };
  return { x: dx / length, y: dy / length };
}

/**
 * Стрелки переходов на карте: от точки портала к целевой плитке. Кривая
 * смещается вбок от прямой, поэтому взаимные переходы A→B и B→A не
 * сливаются в одну линию, а наконечник упирается в границу целевой плитки,
 * а не в её центр. Цель без размещения пропускается.
 */
export function buildPortalLinks({
  placements,
  scenes,
  portalsByScene,
}: {
  placements: readonly MapPlacement[];
  scenes: readonly PortalMapScene[];
  portalsByScene: ReadonlyMap<string, readonly ScenePortal[]>;
}): PortalLink[] {
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const placementById = new Map(
    placements.map((placement) => [placement.sceneId, placement]),
  );
  const links: PortalLink[] = [];
  for (const placement of placements) {
    const source = sceneById.get(placement.sceneId);
    const portals = portalsByScene.get(placement.sceneId) ?? [];
    if (!source) continue;
    for (const portal of portals) {
      const targetPlacement = placementById.get(portal.targetSceneId);
      const target = sceneById.get(portal.targetSceneId);
      if (!targetPlacement || !target) continue;
      const targetRect: GridRect = {
        x: targetPlacement.x,
        y: targetPlacement.y,
        cols: target.grid.cols,
        rows: target.grid.rows,
      };
      const from = { x: placement.x + portal.x, y: placement.y + portal.y };
      const center = {
        x: targetRect.x + targetRect.cols / 2,
        y: targetRect.y + targetRect.rows / 2,
      };
      const to = edgePointToward(targetRect, from);
      // Смещение кривой вбок: у взаимных переходов перпендикуляр меняет
      // знак вместе с направлением, поэтому дуги расходятся.
      const dx = center.x - from.x;
      const dy = center.y - from.y;
      const length = Math.hypot(dx, dy);
      const perpendicular = normalize(-dy, dx);
      const offset = length > 0 ? Math.min(4, Math.max(1, length * 0.12)) : 0;
      const control = {
        x: (from.x + center.x) / 2 + perpendicular.x * offset,
        y: (from.y + center.y) / 2 + perpendicular.y * offset,
      };
      const labelAt = quadPoint(from, control, to, 0.5);
      const direction = normalize(to.x - control.x, to.y - control.y);
      const arrowLength = 0.9;
      const arrowHalf = 0.42;
      const base = {
        x: to.x - direction.x * arrowLength,
        y: to.y - direction.y * arrowLength,
      };
      const side = { x: -direction.y, y: direction.x };
      const arrow: [PortalLinkPoint, PortalLinkPoint, PortalLinkPoint] = [
        to,
        {
          x: base.x + side.x * arrowHalf,
          y: base.y + side.y * arrowHalf,
        },
        {
          x: base.x - side.x * arrowHalf,
          y: base.y - side.y * arrowHalf,
        },
      ];
      links.push({
        portalId: portal.id,
        sourceSceneId: source.id,
        targetSceneId: target.id,
        label: portal.label?.trim() ? portal.label.trim() : null,
        from,
        to,
        control,
        labelAt,
        path: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`,
        arrow,
      });
    }
  }
  return links;
}
