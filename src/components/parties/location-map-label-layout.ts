import {
  quadPoint,
  type CanvasSize,
  type PortalLink,
  type PortalLinkPoint,
} from './location-map-geometry';

/**
 * ─── LANDMARK: LOCATION MAP PORTAL LABELS ─────────────────────────────────
 * Раскладка подписей переходов на карте локации. Подпись ставится за точкой
 * портала, внутри исходной сцены и со стороны, противоположной цели: так она
 * не закрывает маркер и начало стрелки и остаётся рядом с дверью, к которой
 * относится. Если якорь занят подписью сцены, другим чипом или маркером
 * портала, greedy-поиск берёт ближайшую свободную позицию по сетке вокруг
 * якоря и вдоль кривой. Не нашедшая места подпись скрывается: список
 * переходов в панели остаётся источником истины, а наложение чипов хуже
 * пропавшей подписи.
 *
 * Размеры и препятствия приходят в клетках холста (как и вся геометрия карты),
 * поэтому раскладка не зависит от зума; пиксельные размеры измеряет
 * `LocationMapPortals` до масштабирования мира.
 */

export interface PortalLabelSize {
  width: number;
  height: number;
}

export interface PortalLabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PortalLabelPlacement {
  x: number;
  y: number;
}

export interface PortalLabelLayout {
  /** Центр подписи в клетках холста. */
  placements: Map<string, PortalLabelPlacement>;
  /** Подписи без свободного места: их не показываем, чтобы не было наложений. */
  hidden: Set<string>;
}

export interface LayoutPortalLabelsOptions {
  links: readonly PortalLink[];
  canvas: CanvasSize;
  /** Размеры подписей по id портала; без размера ссылка не раскладывается. */
  sizes: ReadonlyMap<string, PortalLabelSize>;
  /** Занятые прямоугольники в клетках: подписи сцен и прочие чипы. */
  obstacles?: readonly PortalLabelBox[];
  /** Минимальный зазор между прямоугольниками подписей и препятствиями. */
  gap?: number;
  /** Минимальный отступ подписи от края холста. */
  edge?: number;
  /** Радиус вокруг точки портала, который подпись не должна перекрывать. */
  markerRadius?: number;
}

/** Зазор по умолчанию: на телефоне это ~3 px, на десктопе ~7 px. */
const DEFAULT_GAP = 0.4;
const DEFAULT_EDGE = 0.2;
/** Больше кандидатов на ссылку не нужно: первые свободные и так ближе всего. */
const MAX_CANDIDATES_PER_LINK = 32;
/** Сетка вокруг якоря: полшага по высоте и четверть ширины подписи. */
const COLUMN_STEP_RATIO = 0.25;
const ROW_STEP_RATIO = 0.5;
const GRID_COLUMNS = 8;
const GRID_ROWS = 10;
/** Точки кривой, если сетка вокруг якоря упёрлась в занятые места. */
const CURVE_POINTS = [0.15, 0.3, 0.45, 0.6] as const;

function normalize(dx: number, dy: number): PortalLinkPoint {
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x: 0, y: 0 };
  return { x: dx / length, y: dy / length };
}

function boxAt(center: PortalLinkPoint, size: PortalLabelSize): PortalLabelBox {
  return {
    x: center.x - size.width / 2,
    y: center.y - size.height / 2,
    width: size.width,
    height: size.height,
  };
}

function boxesOverlap(
  a: PortalLabelBox,
  b: PortalLabelBox,
  gap: number,
): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

/** Расстояние от точки до прямоугольника (0, если точка внутри). */
function pointToBoxDistance(
  point: PortalLinkPoint,
  box: PortalLabelBox,
): number {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

function insideCanvas(
  box: PortalLabelBox,
  canvas: CanvasSize,
  edge: number,
): boolean {
  return (
    box.x >= edge &&
    box.y >= edge &&
    box.x + box.width <= canvas.cols - edge &&
    box.y + box.height <= canvas.rows - edge
  );
}

/** Направление от портала к цели; у вырожденной стрелки — к контрольной точке. */
function linkDirection(link: PortalLink): PortalLinkPoint {
  const direct = normalize(link.to.x - link.from.x, link.to.y - link.from.y);
  if (direct.x !== 0 || direct.y !== 0) return direct;
  return normalize(link.control.x - link.from.x, link.control.y - link.from.y);
}

/**
 * Центр подписи за порталом: отступаем от точки на опору прямоугольника вдоль
 * направления стрелки плюс зазор маркера, чтобы не накрыть ручку перехода.
 */
function anchorFor(
  link: PortalLink,
  size: PortalLabelSize,
  markerRadius: number,
  gap: number,
): PortalLinkPoint {
  const direction = linkDirection(link);
  const support =
    Math.abs(direction.x) * (size.width / 2) +
    Math.abs(direction.y) * (size.height / 2);
  const offset = support + markerRadius + gap;
  return {
    x: link.from.x - direction.x * offset,
    y: link.from.y - direction.y * offset,
  };
}

interface LabelCandidate {
  linkIndex: number;
  center: PortalLinkPoint;
  box: PortalLabelBox;
  cost: number;
  order: number;
}

/**
 * Раскладывает подписи переходов без наложений. Кандидаты собираются по всем
 * ссылкам сразу и назначаются от самого близкого к якорю: так подпись, у
 * которой мало свободных мест, получает шанс раньше соседей с запасом.
 */
export function layoutPortalLabels({
  links,
  canvas,
  sizes,
  obstacles = [],
  gap = DEFAULT_GAP,
  edge = DEFAULT_EDGE,
  markerRadius = 0,
}: LayoutPortalLabelsOptions): PortalLabelLayout {
  const anchors = links.map((link) => {
    const size = sizes.get(link.portalId);
    return size ? anchorFor(link, size, markerRadius, gap) : null;
  });

  const candidates: LabelCandidate[] = [];
  links.forEach((link, linkIndex) => {
    const size = sizes.get(link.portalId);
    const anchor = anchors[linkIndex];
    if (!size || !anchor || size.width <= 0 || size.height <= 0) return;

    const stepX = Math.max(0.6, size.width * COLUMN_STEP_RATIO);
    const stepY = Math.max(0.6, size.height * ROW_STEP_RATIO);
    const positions: { center: PortalLinkPoint; cost: number }[] = [];
    for (let row = -GRID_ROWS; row <= GRID_ROWS; row += 1) {
      for (let column = -GRID_COLUMNS; column <= GRID_COLUMNS; column += 1) {
        positions.push({
          center: {
            x: anchor.x + column * stepX,
            y: anchor.y + row * stepY,
          },
          cost: Math.hypot(column * stepX, row * stepY),
        });
      }
    }
    for (const t of CURVE_POINTS) {
      const point = quadPoint(link.from, link.control, link.to, t);
      positions.push({
        center: point,
        cost: Math.hypot(point.x - anchor.x, point.y - anchor.y) + 0.5,
      });
    }
    positions.sort((a, b) => a.cost - b.cost);

    let order = 0;
    for (const position of positions) {
      const box = boxAt(position.center, size);
      if (!insideCanvas(box, canvas, edge)) continue;
      if (obstacles.some((obstacle) => boxesOverlap(box, obstacle, gap))) {
        continue;
      }
      // Подпись не должна накрывать ни один маркер перехода, включая свой:
      // иначе ручка и начало стрелки прячутся под чипом.
      if (
        links.some(
          (other) => pointToBoxDistance(other.from, box) < markerRadius,
        )
      ) {
        continue;
      }
      candidates.push({
        linkIndex,
        center: position.center,
        box,
        cost: position.cost,
        order,
      });
      order += 1;
      if (order >= MAX_CANDIDATES_PER_LINK) break;
    }
  });

  candidates.sort(
    (a, b) => a.cost - b.cost || a.order - b.order || a.linkIndex - b.linkIndex,
  );

  const assigned: (LabelCandidate | null)[] = links.map(() => null);
  const placed: PortalLabelBox[] = [];
  for (const candidate of candidates) {
    if (assigned[candidate.linkIndex]) continue;
    if (placed.some((box) => boxesOverlap(candidate.box, box, gap))) {
      continue;
    }
    assigned[candidate.linkIndex] = candidate;
    placed.push(candidate.box);
  }

  const placements = new Map<string, PortalLabelPlacement>();
  const hidden = new Set<string>();
  links.forEach((link, linkIndex) => {
    if (!sizes.get(link.portalId)) return;
    const candidate = assigned[linkIndex];
    if (candidate) {
      placements.set(link.portalId, {
        x: candidate.center.x,
        y: candidate.center.y,
      });
    } else {
      hidden.add(link.portalId);
    }
  });
  return { placements, hidden };
}
