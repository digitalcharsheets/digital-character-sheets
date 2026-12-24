'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';

import { MapPin, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { SCENE_PALETTE, type SceneBackground } from '@/lib/scene';
import { cn } from '@/lib/utils';

import {
  clampPortalLocalPoint,
  mapClientPointToCanvas,
  snapPortalPoint,
  type CanvasSize,
  type MapPlacement,
  type PortalLink,
  type PortalMapScene,
} from './location-map-geometry';
import {
  layoutPortalLabels,
  type PortalLabelBox,
  type PortalLabelLayout,
  type PortalLabelSize,
} from './location-map-label-layout';
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from './use-location-map-view';

/**
 * ─── LANDMARK: LOCATION MAP OVERLAYS ──────────────────────────────────────
 * Слои поверх плиток композитной карты: сетка-подложка, стрелки переходов с
 * подписями и ручками перетаскивания, направляющие магнита, пустое состояние
 * и кнопки зума. Вынесены из `location-map.tsx`, чтобы карта оставалась в
 * бюджете 800 строк, а разметка слоёв не смешивалась с перетаскиванием и
 * камерой.
 *
 * Все слои живут внутри трансформируемого мира карты и позиционируются в
 * клетках холста; кнопки зума — вне мира, в экранных пикселях.
 */

export function LocationMapGrid({
  canvas,
  background,
}: {
  canvas: CanvasSize;
  background: SceneBackground;
}) {
  const paths = useMemo(() => {
    const minor: string[] = [];
    const major: string[] = [];
    for (let x = 1; x < canvas.cols; x += 1) {
      (x % 4 === 0 ? major : minor).push(`M ${x} 0 V ${canvas.rows}`);
    }
    for (let y = 1; y < canvas.rows; y += 1) {
      (y % 4 === 0 ? major : minor).push(`M 0 ${y} H ${canvas.cols}`);
    }
    return { minor: minor.join(' '), major: major.join(' ') };
  }, [canvas.cols, canvas.rows]);
  const isPaper = background === 'paper';
  const color = isPaper
    ? SCENE_PALETTE.gridOnPaper
    : background === 'none'
      ? 'hsl(var(--border))'
      : SCENE_PALETTE.grid;
  return (
    <svg
      aria-hidden
      data-testid="location-map-grid"
      viewBox={`0 0 ${canvas.cols} ${canvas.rows}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    >
      <path
        d={paths.minor}
        fill="none"
        stroke={color}
        strokeOpacity={isPaper ? 0.16 : 0.1}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={paths.major}
        fill="none"
        stroke={color}
        strokeOpacity={isPaper ? 0.32 : 0.24}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Сравнение раскладок без лишней перерисовки после ресайза/загрузки шрифтов. */
function samePortalLabelLayout(
  previous: PortalLabelLayout | null,
  next: PortalLabelLayout,
): boolean {
  if (!previous) return false;
  if (
    previous.placements.size !== next.placements.size ||
    previous.hidden.size !== next.hidden.size
  ) {
    return false;
  }
  for (const [portalId, point] of next.placements) {
    const current = previous.placements.get(portalId);
    if (
      !current ||
      Math.abs(current.x - point.x) > 0.001 ||
      Math.abs(current.y - point.y) > 0.001
    ) {
      return false;
    }
  }
  for (const portalId of next.hidden) {
    if (!previous.hidden.has(portalId)) return false;
  }
  return true;
}

/**
 * Стрелки переходов: от точки портала к границе целевой плитки. Наконечник и
 * маркер — SVG в клетках холста, подпись — HTML-плашка, чтобы текст не
 * масштабировался вместе с линиями и оставался читаемым на любом фоне.
 *
 * Подписи раскладываются по измеренным в DOM размерам в клетках холста:
 * замер идёт до первой отрисовки, поэтому наложения из `labelAt` не успевают
 * мигнуть. Если у карты ещё нет размера (SSR/jsdom), остаются позиции по
 * середине кривой.
 */
export function LocationMapPortals({
  mapRef,
  links,
  canvas,
  selectedSceneId,
  targetNames,
  placements,
  showHandles = false,
}: {
  mapRef: RefObject<HTMLDivElement | null>;
  links: readonly PortalLink[];
  canvas: CanvasSize;
  selectedSceneId: string | null;
  targetNames: ReadonlyMap<string, string>;
  /** Позиции плиток: по ним ищутся подписи сцен, которые нельзя перекрыть. */
  placements: readonly MapPlacement[];
  /** Ручки перетаскивания видны: подписи обходят и их круги. */
  showHandles?: boolean;
}) {
  const { t } = useTranslation();
  const labelRefs = useRef(new Map<string, HTMLSpanElement>());
  const [layout, setLayout] = useState<PortalLabelLayout | null>(null);
  const [layoutEpoch, setLayoutEpoch] = useState(0);

  // Размер подписи в клетках меняется вместе с шириной карты, поэтому ресайз
  // пересчитывает раскладку; зум на неё не влияет, мир масштабируется целиком.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setLayoutEpoch((value) => value + 1);
    });
    observer.observe(map);
    return () => observer.disconnect();
  }, [mapRef]);

  // Inter подгружается после первого кадра и меняет ширину текста; без
  // пересчёта после `fonts.ready` чипы могли бы разойтись с замером.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) setLayoutEpoch((value) => value + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map || links.length === 0) return;
    const mapWidth = map.clientWidth;
    const mapHeight = map.clientHeight;
    if (mapWidth <= 0 || mapHeight <= 0) return;
    const cellX = mapWidth / canvas.cols;
    const cellY = mapHeight / canvas.rows;
    if (cellX <= 0 || cellY <= 0) return;

    const sizes = new Map<string, PortalLabelSize>();
    for (const link of links) {
      const element = labelRefs.current.get(link.portalId);
      if (!element || element.offsetWidth <= 0 || element.offsetHeight <= 0) {
        return;
      }
      sizes.set(link.portalId, {
        width: element.offsetWidth / cellX,
        height: element.offsetHeight / cellY,
      });
    }

    const placementById = new Map(
      placements.map((placement) => [placement.sceneId, placement]),
    );
    const obstacles: PortalLabelBox[] = [];
    map
      .querySelectorAll<HTMLElement>('[data-testid="location-map-scene-label"]')
      .forEach((element) => {
        const sceneId = element.dataset.sceneId;
        const placement = sceneId ? placementById.get(sceneId) : undefined;
        if (
          !placement ||
          element.offsetWidth <= 0 ||
          element.offsetHeight <= 0
        ) {
          return;
        }
        obstacles.push({
          x: placement.x + element.offsetLeft / cellX,
          y: placement.y + element.offsetTop / cellY,
          width: element.offsetWidth / cellX,
          height: element.offsetHeight / cellY,
        });
      });

    const cellPx = Math.min(cellX, cellY);
    const next = layoutPortalLabels({
      links,
      canvas,
      sizes,
      obstacles,
      // Ручка перехода — круг 20 px с тенью; зазор по меньшей оси не даёт
      // подписи накрыть маркер даже на узкой карте.
      markerRadius: showHandles ? 12 / cellPx : 0.5,
    });
    setLayout((previous) =>
      samePortalLabelLayout(previous, next) ? previous : next,
    );
  }, [
    mapRef,
    links,
    canvas,
    targetNames,
    t,
    placements,
    showHandles,
    layoutEpoch,
  ]);

  if (links.length === 0) return null;
  const layoutReady =
    layout !== null &&
    links.every(
      (link) =>
        layout.placements.has(link.portalId) ||
        layout.hidden.has(link.portalId),
    );
  return (
    <>
      <svg
        aria-hidden
        data-testid="location-map-portals"
        viewBox={`0 0 ${canvas.cols} ${canvas.rows}`}
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
      >
        {links.map((link) => {
          const highlighted = link.sourceSceneId === selectedSceneId;
          const stroke = 'hsl(var(--primary))';
          return (
            <g
              key={link.portalId}
              data-testid="location-portal-link"
              data-portal-id={link.portalId}
              data-source-scene-id={link.sourceSceneId}
              data-target-scene-id={link.targetSceneId}
              data-highlighted={highlighted ? 'true' : undefined}
            >
              <path
                d={link.path}
                fill="none"
                stroke={SCENE_PALETTE.portalLinkShadow}
                strokeWidth={0.38}
                strokeLinecap="round"
              />
              <path
                d={link.path}
                fill="none"
                stroke={stroke}
                strokeWidth={highlighted ? 0.22 : 0.16}
                strokeLinecap="round"
              />
              <circle
                cx={link.from.x}
                cy={link.from.y}
                r={0.36}
                fill={stroke}
                stroke={SCENE_PALETTE.portalLinkEdge}
                strokeWidth={0.12}
              />
              <polygon
                points={link.arrow
                  .map((point) => `${point.x},${point.y}`)
                  .join(' ')}
                fill={stroke}
                stroke={SCENE_PALETTE.portalArrowEdge}
                strokeWidth={0.08}
              />
            </g>
          );
        })}
      </svg>
      {links.map((link) => {
        const text =
          link.label ??
          targetNames.get(link.targetSceneId) ??
          t('scenes.portalUnnamed');
        const highlighted = link.sourceSceneId === selectedSceneId;
        const placed = layout?.placements.get(link.portalId);
        const hidden = layout?.hidden.has(link.portalId) ?? false;
        const point = placed ?? link.labelAt;
        return (
          <span
            key={`label-${link.portalId}`}
            ref={(element) => {
              if (element) labelRefs.current.set(link.portalId, element);
              else labelRefs.current.delete(link.portalId);
            }}
            data-testid="location-portal-label"
            data-portal-id={link.portalId}
            data-layout-ready={layoutReady ? 'true' : undefined}
            data-hidden={hidden ? 'true' : undefined}
            title={text}
            className={cn(
              'border-border bg-card/95 text-foreground text-10px pointer-events-none absolute z-40 max-w-[10rem] -translate-x-1/2 -translate-y-1/2 truncate rounded border px-1 py-0.5 leading-tight font-medium shadow-sm',
              highlighted && 'border-primary',
              hidden && 'invisible',
            )}
            style={{
              left: `${(point.x / canvas.cols) * 100}%`,
              top: `${(point.y / canvas.rows) * 100}%`,
            }}
          >
            {text}
          </span>
        );
      })}
    </>
  );
}

/** Шаг координат портала: 0.5 клетки — как хранит `ScenePortal`. */
const PORTAL_STEP = 0.5;

const PORTAL_ARROW_DELTAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface PortalDragInfo {
  sourceSceneId: string;
  portalId: string;
  pointerId: number;
  originX: number;
  originY: number;
  previewX: number;
  previewY: number;
}

interface PortalDragPreview {
  sourceSceneId: string;
  portalId: string;
  x: number;
  y: number;
}

interface PortalHandle {
  link: PortalLink;
  grid: { cols: number; rows: number };
  sourceName: string;
  targetName: string;
  /** Позиция плитки-источника в клетках холста. */
  placementX: number;
  placementY: number;
  /** Локальная точка портала в клетках исходной сцены. */
  localX: number;
  localY: number;
}

/**
 * Ручки перетаскивания переходов: маркер в точке `from` внутри
 * трансформируемого мира карты. Живут отдельным слоем от `LocationMap`,
 * потому что drag ручки — это не панорама и не перетаскивание плитки:
 * указатель захватывается на ручке, координаты считаются от курсора через
 * `mapClientPointToCanvas` (zoom/pan), зажимаются в сетку исходной сцены и
 * округляются до шага 0.5. Клик по ручке не выбирает сцену под ней.
 */
export function LocationMapPortalHandles({
  mapRef,
  view,
  placements,
  scenes,
  links,
  canvas,
  targetNames,
  onMove,
}: {
  mapRef: RefObject<HTMLDivElement | null>;
  view: { zoom: number; panX: number; panY: number };
  placements: readonly MapPlacement[];
  scenes: readonly PortalMapScene[];
  links: readonly PortalLink[];
  canvas: CanvasSize;
  targetNames: ReadonlyMap<string, string>;
  onMove: (
    sourceSceneId: string,
    portalId: string,
    x: number,
    y: number,
  ) => void;
}) {
  const { t } = useTranslation();
  const dragRef = useRef<PortalDragInfo | null>(null);
  const [drag, setDrag] = useState<PortalDragPreview | null>(null);

  const handles = useMemo<PortalHandle[]>(() => {
    if (links.length === 0) return [];
    const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
    const placementById = new Map(
      placements.map((placement) => [placement.sceneId, placement]),
    );
    const items: PortalHandle[] = [];
    for (const link of links) {
      const placement = placementById.get(link.sourceSceneId);
      const scene = sceneById.get(link.sourceSceneId);
      if (!placement || !scene) continue;
      items.push({
        link,
        grid: scene.grid,
        sourceName: scene.name,
        targetName:
          targetNames.get(link.targetSceneId) ?? t('scenes.portalUnnamed'),
        placementX: placement.x,
        placementY: placement.y,
        localX: link.from.x - placement.x,
        localY: link.from.y - placement.y,
      });
    }
    return items;
  }, [links, placements, scenes, t, targetNames]);

  /** Курсор → локальные координаты портала: холст, сцена, clamp, шаг 0.5. */
  const localFromClient = (
    clientX: number,
    clientY: number,
    handle: PortalHandle,
  ): { x: number; y: number } => {
    const map = mapRef.current;
    if (!map) return { x: handle.localX, y: handle.localY };
    const rect = map.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { x: handle.localX, y: handle.localY };
    }
    const point = mapClientPointToCanvas(
      { clientX, clientY },
      {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
      view,
      canvas,
    );
    const clamped = clampPortalLocalPoint(
      point.x - handle.placementX,
      point.y - handle.placementY,
      handle.grid,
    );
    return snapPortalPoint(clamped.x, clamped.y);
  };

  const startDrag = (
    event: PointerEvent<HTMLButtonElement>,
    handle: PortalHandle,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const target = event.currentTarget;
    // preventDefault не даёт браузеру сфокусировать кнопку самому, а после
    // перетаскивания ручка должна остаться доступной с клавиатуры.
    target.focus({ preventScroll: true });
    target.setPointerCapture(event.pointerId);
    dragRef.current = {
      sourceSceneId: handle.link.sourceSceneId,
      portalId: handle.link.portalId,
      pointerId: event.pointerId,
      originX: handle.localX,
      originY: handle.localY,
      previewX: handle.localX,
      previewY: handle.localY,
    };
    setDrag({
      sourceSceneId: handle.link.sourceSceneId,
      portalId: handle.link.portalId,
      x: handle.localX,
      y: handle.localY,
    });
  };

  const continueDrag = (
    event: PointerEvent<HTMLButtonElement>,
    handle: PortalHandle,
  ) => {
    const info = dragRef.current;
    if (
      !info ||
      info.pointerId !== event.pointerId ||
      info.portalId !== handle.link.portalId
    ) {
      return;
    }
    const next = localFromClient(event.clientX, event.clientY, handle);
    info.previewX = next.x;
    info.previewY = next.y;
    setDrag({
      sourceSceneId: info.sourceSceneId,
      portalId: info.portalId,
      x: next.x,
      y: next.y,
    });
  };

  const finishDrag = (
    event: PointerEvent<HTMLButtonElement>,
    handle: PortalHandle,
    commit: boolean,
  ) => {
    const info = dragRef.current;
    if (
      !info ||
      info.pointerId !== event.pointerId ||
      info.portalId !== handle.link.portalId
    ) {
      return;
    }
    dragRef.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!commit) return;
    if (info.previewX === info.originX && info.previewY === info.originY) {
      return;
    }
    onMove(info.sourceSceneId, info.portalId, info.previewX, info.previewY);
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    handle: PortalHandle,
  ) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const delta = PORTAL_ARROW_DELTAS[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = clampPortalLocalPoint(
      handle.localX + delta[0] * PORTAL_STEP,
      handle.localY + delta[1] * PORTAL_STEP,
      handle.grid,
    );
    const next = snapPortalPoint(clamped.x, clamped.y);
    if (next.x === handle.localX && next.y === handle.localY) return;
    onMove(handle.link.sourceSceneId, handle.link.portalId, next.x, next.y);
  };

  if (handles.length === 0) return null;
  return (
    <>
      {handles.map((handle) => {
        const activeDrag =
          drag &&
          drag.sourceSceneId === handle.link.sourceSceneId &&
          drag.portalId === handle.link.portalId
            ? drag
            : null;
        const dragging = activeDrag !== null;
        const localX = activeDrag ? activeDrag.x : handle.localX;
        const localY = activeDrag ? activeDrag.y : handle.localY;
        const dragLabel = t('scenes.portalDragLabel', {
          from: handle.sourceName,
          to: handle.targetName,
        });
        return (
          <button
            key={handle.link.portalId}
            type="button"
            data-testid="location-portal-handle"
            data-portal-id={handle.link.portalId}
            data-source-scene-id={handle.link.sourceSceneId}
            data-target-scene-id={handle.link.targetSceneId}
            data-x={localX}
            data-y={localY}
            data-dragging={dragging ? 'true' : undefined}
            aria-label={dragLabel}
            title={dragLabel}
            className={cn(
              'border-primary bg-card text-primary-soft-foreground focus-visible:ring-ring absolute z-40 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 shadow-sm select-none hover:scale-110 focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing',
              dragging &&
                'ring-primary/40 z-50 scale-125 cursor-grabbing ring-4',
            )}
            style={{
              left: `${((handle.placementX + localX) / canvas.cols) * 100}%`,
              top: `${((handle.placementY + localY) / canvas.rows) * 100}%`,
            }}
            onPointerDown={(event) => startDrag(event, handle)}
            onPointerMove={(event) => continueDrag(event, handle)}
            onPointerUp={(event) => finishDrag(event, handle, true)}
            onPointerCancel={(event) => finishDrag(event, handle, false)}
            onKeyDown={(event) => handleKeyDown(event, handle)}
          >
            <span className="bg-primary h-1.5 w-1.5 rounded-full" aria-hidden />
          </button>
        );
      })}
    </>
  );
}

/** Направляющие магнита: вертикальная и горизонтальная линии по границам стыка. */
export function LocationMapGuides({
  canvas,
  guideX,
  guideY,
}: {
  canvas: CanvasSize;
  guideX: number | null;
  guideY: number | null;
}) {
  if (guideX === null && guideY === null) return null;
  return (
    <>
      {guideX !== null ? (
        <span
          aria-hidden
          data-testid="location-map-guide-x"
          data-cell={guideX}
          className="bg-primary pointer-events-none absolute top-0 bottom-0 z-50 w-0.5 -translate-x-1/2"
          style={{ left: `${(guideX / canvas.cols) * 100}%` }}
        />
      ) : null}
      {guideY !== null ? (
        <span
          aria-hidden
          data-testid="location-map-guide-y"
          data-cell={guideY}
          className="bg-primary pointer-events-none absolute right-0 left-0 z-50 h-0.5 -translate-y-1/2"
          style={{ top: `${(guideY / canvas.rows) * 100}%` }}
        />
      ) : null}
    </>
  );
}

export function LocationMapEmpty() {
  const { t } = useTranslation();
  return (
    <div
      data-testid="location-map-empty"
      className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-1.5 p-4 text-center"
    >
      <span className="bg-card/90 text-foreground flex h-9 w-9 items-center justify-center rounded-full shadow-sm">
        <MapPin className="h-4 w-4" aria-hidden />
      </span>
      <p className="bg-card/90 text-foreground rounded px-2 py-0.5 text-sm font-medium shadow-sm">
        {t('scenes.locationEmpty')}
      </p>
      <p className="bg-card/90 text-muted-foreground hidden rounded px-2 py-0.5 text-xs shadow-sm sm:block">
        {t('scenes.locationEmptyHint')}
      </p>
    </div>
  );
}

export function LocationMapControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-map-control="true"
      className="border-border bg-card/95 absolute right-2 bottom-2 z-50 flex items-center gap-0.5 rounded-md border p-0.5 shadow-sm"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomOut')}
        title={t('scenes.zoomOut')}
        disabled={zoom <= MAP_MIN_ZOOM}
        onClick={onZoomOut}
        data-testid="location-map-zoom-out"
      >
        <ZoomOut className="h-4 w-4" aria-hidden />
      </Button>
      <span
        data-testid="location-map-zoom"
        className="text-muted-foreground text-11px w-10 text-center tabular-nums"
      >
        {Math.round(zoom * 100)}%
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomIn')}
        title={t('scenes.zoomIn')}
        disabled={zoom >= MAP_MAX_ZOOM}
        onClick={onZoomIn}
        data-testid="location-map-zoom-in"
      >
        <ZoomIn className="h-4 w-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomFit')}
        title={t('scenes.zoomFit')}
        disabled={zoom <= MAP_MIN_ZOOM}
        onClick={onFit}
        data-testid="location-map-zoom-fit"
      >
        <Maximize2 className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}
