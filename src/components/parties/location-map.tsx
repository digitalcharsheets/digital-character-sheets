'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import {
  SCENE_PALETTE,
  type ScenePortal,
  type SceneSummaryView,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import {
  buildPortalLinks,
  canvasTilePercent,
  findPlacementBlocker,
  snapPlacement,
  type CanvasSize,
  type PlacedRect,
  type PortalLink,
} from './location-map-geometry';
import {
  LocationMapControls,
  LocationMapEmpty,
  LocationMapGrid,
  LocationMapGuides,
  LocationMapPortalHandles,
  LocationMapPortals,
} from './location-map-overlays';
import { ScenePreview } from './scene-preview';
import { MAP_ZOOM_STEP, useLocationMapView } from './use-location-map-view';

/**
 * ─── LANDMARK: LOCATION MAP ───────────────────────────────────────────────
 * Композитная карта локации на фиксированном холсте `location.cols ×
 * location.rows` (48×32 или 72×48): сцены — плитки на своих клетках, а не
 * bbox сцен. Превью — GM-`ScenePreview` без `hideTokens`: токены, HP и маркер
 * скрытых видны мастеру так же, как в редакторе; ТВ по-прежнему показывает
 * только активную сцену.
 *
 * Клик по плитке только выбирает сцену (на ТВ включает явная кнопка
 * «Показать» в строке/панели выбранной сцены). В режиме расстановки плитка
 * перетаскивается целиком: магнит притягивает к краям соседей и холста с
 * направляющими и подсветкой стыка, наложение показывается красным призраком
 * и не коммитится. Камера (зум/панорама) — в `use-location-map-view`, слои
 * сетки/переходов/направляющих — в `location-map-overlays`.
 */
type MapScene = Pick<SceneSummaryView, 'id' | 'name' | 'grid' | 'rev'>;

const ARROW_DELTAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface DragInfo {
  sceneId: string;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  cellW: number;
  cellH: number;
  previewX: number;
  previewY: number;
  blocker: string | null;
}

interface DragPreview {
  sceneId: string;
  x: number;
  y: number;
  blocker: string | null;
  touching: string[];
  guideX: number | null;
  guideY: number | null;
}

export interface LocationMapProps {
  partyId: string;
  location: Pick<
    PartyLocationRecord,
    'id' | 'name' | 'background' | 'scenes' | 'cols' | 'rows'
  >;
  /** Сводки сцен, из которых собирается карта (имя, размер, версия). */
  scenes: readonly MapScene[];
  activeSceneId: string | null;
  /** Мастер на десктопе/планшете: выбор, зум/панорама, клавиатура. */
  interactive?: boolean;
  /** Режим «Расставить сцены»: drag, стрелки и выбор плитки. */
  layout?: boolean;
  selectedSceneId?: string | null;
  /** Переходы сцен локации (GM-записи): стрелки и маркеры на карте. */
  portalsByScene?: ReadonlyMap<string, readonly ScenePortal[]>;
  /**
   * Перетаскивание маркеров переходов (координаты локальные для исходной
   * сцены, 0…cols / 0…rows, шаг 0.5). Без пропа ручки не показываются:
   * просмотрщик и read-only режим остаются только со стрелками.
   */
  onPortalMove?: (
    sourceSceneId: string,
    portalId: string,
    x: number,
    y: number,
  ) => void;
  /**
   * Просмотрщик: панорама начинается и на плитке сцены, а не только на фоне.
   * В обзоре плитка остаётся кликом/перетаскиванием сцены.
   */
  panAnywhere?: boolean;
  onSelect?: (sceneId: string) => void;
  onMove?: (sceneId: string, x: number, y: number) => void;
  onNudge?: (sceneId: string, dx: number, dy: number) => void;
  /** Drop в занятую клетку: позиция не отправляется, обзор показывает ошибку. */
  onBlocked?: (
    sceneId: string,
    x: number,
    y: number,
    blockerSceneId: string,
  ) => void;
  className?: string;
  style?: CSSProperties;
}

export function LocationMap({
  partyId,
  location,
  scenes,
  activeSceneId,
  interactive = false,
  layout = false,
  selectedSceneId = null,
  portalsByScene,
  onPortalMove,
  panAnywhere = false,
  onSelect,
  onMove,
  onNudge,
  onBlocked,
  className,
  style,
}: LocationMapProps) {
  const { t } = useTranslation();
  const mapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const [drag, setDrag] = useState<DragPreview | null>(null);

  const canvas = useMemo<CanvasSize>(
    () => ({ cols: location.cols, rows: location.rows }),
    [location.cols, location.rows],
  );
  const sceneById = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene])),
    [scenes],
  );
  const sceneNames = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene.name])),
    [scenes],
  );
  const placements = useMemo(
    () =>
      location.scenes.filter((placement) => sceneById.has(placement.sceneId)),
    [location.scenes, sceneById],
  );
  const isEmpty = placements.length === 0;

  const resetKey = `${location.id}:${canvas.cols}x${canvas.rows}`;
  const {
    view,
    panning,
    canPan,
    zoomBy,
    fit,
    startPan,
    movePan,
    finishPan,
    consumePanClick,
    resetPanClick,
  } = useLocationMapView({ mapRef, interactive, resetKey, panAnywhere });

  // Смена холста/локации сбрасывает и перетаскивание: координаты плитки в
  // старом холсте к новому не относятся.
  useEffect(() => {
    setDrag(null);
    dragRef.current = null;
  }, [resetKey]);

  const isPaper = location.background === 'paper';
  const backgroundColor = isPaper
    ? SCENE_PALETTE.paperBase
    : location.background === 'none'
      ? 'transparent'
      : SCENE_PALETTE.mapBase;

  // ─── ПЕРЕТАСКИВАНИЕ ПЛИТОК ────────────────────────────────────────────────

  const canDrag = interactive && layout && Boolean(onMove);
  const placedRects = useMemo<PlacedRect[]>(
    () =>
      placements.flatMap((placement) => {
        const scene = sceneById.get(placement.sceneId);
        if (!scene) return [];
        return [
          {
            sceneId: placement.sceneId,
            x: placement.x,
            y: placement.y,
            cols: scene.grid.cols,
            rows: scene.grid.rows,
          },
        ];
      }),
    [placements, sceneById],
  );

  const startDrag = (
    event: PointerEvent<HTMLButtonElement>,
    scene: MapScene,
    x: number,
    y: number,
  ) => {
    if (!canDrag || event.button !== 0) return;
    event.stopPropagation();
    const map = mapRef.current;
    if (!map) return;
    const rect = map.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    dragRef.current = {
      sceneId: scene.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: x,
      originY: y,
      cellW: (rect.width / canvas.cols) * view.zoom,
      cellH: (rect.height / canvas.rows) * view.zoom,
      previewX: x,
      previewY: y,
      blocker: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect?.(scene.id);
    setDrag({
      sceneId: scene.id,
      x,
      y,
      blocker: null,
      touching: [],
      guideX: null,
      guideY: null,
    });
  };

  const continueDrag = (
    event: PointerEvent<HTMLButtonElement>,
    scene: MapScene,
  ) => {
    const info = dragRef.current;
    if (!info || info.sceneId !== scene.id) return;
    if (info.cellW <= 0 || info.cellH <= 0) return;
    const rawX = info.originX + (event.clientX - info.startX) / info.cellW;
    const rawY = info.originY + (event.clientY - info.startY) / info.cellH;
    const others = placedRects.filter((rect) => rect.sceneId !== scene.id);
    const snap = snapPlacement({
      rawX,
      rawY,
      moving: {
        sceneId: scene.id,
        cols: scene.grid.cols,
        rows: scene.grid.rows,
      },
      others,
      canvas,
    });
    const moving: PlacedRect = {
      sceneId: scene.id,
      x: snap.x,
      y: snap.y,
      cols: scene.grid.cols,
      rows: scene.grid.rows,
    };
    const blocker = findPlacementBlocker(others, moving);
    info.previewX = snap.x;
    info.previewY = snap.y;
    info.blocker = blocker;
    setDrag({
      sceneId: scene.id,
      x: snap.x,
      y: snap.y,
      blocker,
      touching: snap.touching,
      guideX: snap.guideX,
      guideY: snap.guideY,
    });
  };

  const finishDrag = (
    event: PointerEvent<HTMLButtonElement>,
    scene: MapScene,
    commit: boolean,
  ) => {
    const info = dragRef.current;
    if (!info || info.sceneId !== scene.id) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDrag(null);
    if (!commit) return;
    if (info.previewX === info.originX && info.previewY === info.originY) {
      return;
    }
    // Наложение не коммитим: сервер всё равно откажет, а мастеру нужна
    // причина с именем мешающей сцены, а не молчаливый откат плитки.
    if (info.blocker) {
      onBlocked?.(scene.id, info.previewX, info.previewY, info.blocker);
      return;
    }
    onMove?.(scene.id, info.previewX, info.previewY);
  };

  const handleTileKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    scene: MapScene,
  ) => {
    if (!layout || !onNudge) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const delta = ARROW_DELTAS[event.key];
    if (!delta) return;
    event.preventDefault();
    onSelect?.(scene.id);
    onNudge(scene.id, delta[0], delta[1]);
  };

  const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    // Панорама сдвинулась: click после неё не должен открыть сцену под
    // курсором (в просмотрщике плитка открывает SceneViewer).
    if (!consumePanClick()) return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ─── ПРОИЗВОДНЫЕ ДЛЯ РЕНДЕРА ──────────────────────────────────────────────

  const effectivePlacements = useMemo(
    () =>
      placements.map((placement) =>
        drag?.sceneId === placement.sceneId
          ? { ...placement, x: drag.x, y: drag.y }
          : placement,
      ),
    [drag, placements],
  );

  const mapScenes = useMemo(
    () =>
      scenes.map((scene) => ({
        id: scene.id,
        name: scene.name,
        grid: scene.grid,
      })),
    [scenes],
  );

  const links = useMemo<PortalLink[]>(
    () =>
      portalsByScene && portalsByScene.size > 0
        ? buildPortalLinks({
            placements: effectivePlacements,
            scenes: mapScenes,
            portalsByScene,
          })
        : [],
    [effectivePlacements, mapScenes, portalsByScene],
  );

  const touchingIds = useMemo(
    () => new Set(drag?.touching ?? []),
    [drag?.touching],
  );

  const interactiveRoot = interactive && !isEmpty;
  const panEnabled = interactiveRoot && canPan;

  return (
    <div
      ref={mapRef}
      data-testid="location-map"
      data-empty={isEmpty ? 'true' : 'false'}
      data-cols={canvas.cols}
      data-rows={canvas.rows}
      data-zoom={view.zoom.toFixed(2)}
      data-pan={`${view.panX.toFixed(2)},${view.panY.toFixed(2)}`}
      data-layout={layout ? 'true' : undefined}
      role="group"
      aria-label={t('scenes.mapLabel', { name: location.name })}
      className={cn(
        'border-border relative w-full overflow-hidden rounded-lg border',
        layout && 'select-none',
        panEnabled && 'touch-none',
        panEnabled && (panning ? 'cursor-grabbing' : 'cursor-grab'),
        className,
      )}
      style={{
        aspectRatio: `${canvas.cols} / ${canvas.rows}`,
        backgroundColor,
        ...style,
      }}
      onClickCapture={handleClickCapture}
      onPointerDownCapture={resetPanClick}
      onKeyDownCapture={resetPanClick}
      onPointerDown={startPan}
      onPointerMove={movePan}
      onPointerUp={finishPan}
      onPointerCancel={finishPan}
    >
      <div
        className="absolute inset-0"
        style={{
          transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
          transformOrigin: 'center',
        }}
      >
        <LocationMapGrid canvas={canvas} background={location.background} />

        {placements.map((placement) => {
          const scene = sceneById.get(placement.sceneId);
          if (!scene) return null;
          const x = drag?.sceneId === scene.id ? drag.x : placement.x;
          const y = drag?.sceneId === scene.id ? drag.y : placement.y;
          const isActive = scene.id === activeSceneId;
          const isSelected = scene.id === selectedSceneId;
          const isDragging = drag?.sceneId === scene.id;
          const isCollision = isDragging && drag?.blocker !== null;
          const isSnapTarget = touchingIds.has(scene.id);
          const percent = canvasTilePercent(
            { x, y, cols: scene.grid.cols, rows: scene.grid.rows },
            canvas,
          );
          const tileStyle: CSSProperties = {
            left: `${percent.left}%`,
            top: `${percent.top}%`,
            width: `${percent.width}%`,
            height: `${percent.height}%`,
          };
          const ringClass = cn(
            'absolute overflow-hidden',
            isCollision && 'ring-destructive z-20 ring-2 ring-inset',
            !isCollision && isDragging && 'z-20 opacity-80',
            !isCollision && isActive && 'ring-success z-10 ring-2 ring-inset',
            !isCollision &&
              !isActive &&
              isSelected &&
              'ring-foreground/60 z-10 ring-2 ring-inset',
            !isCollision &&
              !isActive &&
              !isSelected &&
              isSnapTarget &&
              'ring-primary/70 z-10 ring-2 ring-inset',
          );
          const content = (
            <>
              <ScenePreview
                partyId={partyId}
                sceneId={scene.id}
                rev={scene.rev}
              />
              <span
                data-testid="location-map-scene-label"
                data-scene-id={scene.id}
                className="text-10px pointer-events-none absolute top-1 left-1 z-10 max-w-[65%] truncate rounded bg-black/70 px-1.5 py-0.5 leading-tight font-semibold tracking-wide text-white uppercase"
              >
                {scene.name}
              </span>
              {isCollision ? (
                <span
                  aria-hidden
                  data-testid="location-map-collision"
                  className="bg-destructive/30 pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                >
                  <span className="bg-destructive text-destructive-foreground text-10px rounded px-1.5 py-0.5 font-semibold shadow-sm">
                    {t('scenes.mapOverlap')}
                  </span>
                </span>
              ) : null}
            </>
          );
          // Активная плитка отличается кольцом и aria-current, а не
          // текстовым бейджем: статус стола один на весь экран.
          const label = isActive
            ? t('scenes.mapTileOnAir', {
                name: scene.name,
                x: placement.x,
                y: placement.y,
              })
            : t('scenes.mapTileLabel', {
                name: scene.name,
                x: placement.x,
                y: placement.y,
              });

          // Плитка — позиционированный контейнер с превью, а поверх него
          // прозрачная кнопка-оверлей: так клик, фокус и перетаскивание живут
          // на контроле кита, а SVG-превью не попадает под его `[&_svg]`.
          return (
            <div
              key={scene.id}
              className={ringClass}
              style={tileStyle}
              data-testid="location-map-tile-wrap"
              data-scene-id={scene.id}
            >
              {interactive ? (
                <>
                  <div
                    aria-hidden
                    className="pointer-events-none relative h-full w-full"
                  >
                    {content}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    data-testid="location-map-tile"
                    data-scene-id={scene.id}
                    data-active={isActive ? 'true' : undefined}
                    data-selected={isSelected ? 'true' : undefined}
                    data-dragging={isDragging ? 'true' : undefined}
                    data-collision={isCollision ? 'true' : undefined}
                    data-snap-target={
                      !isDragging && isSnapTarget ? 'true' : undefined
                    }
                    aria-label={label}
                    aria-current={isActive ? 'true' : undefined}
                    aria-pressed={isSelected}
                    className={cn(
                      'absolute inset-0 block! h-full! w-full! rounded-none! border-0! bg-transparent! p-0! text-transparent hover:bg-transparent! focus-visible:ring-offset-0! focus-visible:ring-inset',
                      panAnywhere && panEnabled
                        ? 'cursor-grab active:cursor-grabbing'
                        : !layout && 'cursor-pointer',
                      canDrag &&
                        'cursor-grab touch-none select-none active:cursor-grabbing',
                    )}
                    onFocus={layout ? () => onSelect?.(scene.id) : undefined}
                    onClick={() => onSelect?.(scene.id)}
                    onKeyDown={
                      layout
                        ? (event) => handleTileKeyDown(event, scene)
                        : undefined
                    }
                    onPointerDown={
                      canDrag
                        ? (event) =>
                            startDrag(event, scene, placement.x, placement.y)
                        : undefined
                    }
                    onPointerMove={
                      canDrag
                        ? (event) => continueDrag(event, scene)
                        : undefined
                    }
                    onPointerUp={
                      canDrag
                        ? (event) => finishDrag(event, scene, true)
                        : undefined
                    }
                    onPointerCancel={
                      canDrag
                        ? (event) => finishDrag(event, scene, false)
                        : undefined
                    }
                  />
                </>
              ) : (
                <div
                  data-testid="location-map-tile"
                  data-scene-id={scene.id}
                  data-active={isActive ? 'true' : undefined}
                  role="img"
                  aria-label={label}
                  aria-current={isActive ? 'true' : undefined}
                  className="relative block h-full w-full"
                >
                  {content}
                </div>
              )}
            </div>
          );
        })}

        <LocationMapPortals
          mapRef={mapRef}
          links={links}
          canvas={canvas}
          selectedSceneId={selectedSceneId}
          targetNames={sceneNames}
          placements={effectivePlacements}
          showHandles={Boolean(onPortalMove)}
        />
        {onPortalMove ? (
          <LocationMapPortalHandles
            key={resetKey}
            mapRef={mapRef}
            view={view}
            placements={effectivePlacements}
            scenes={mapScenes}
            links={links}
            canvas={canvas}
            targetNames={sceneNames}
            onMove={onPortalMove}
          />
        ) : null}
        <LocationMapGuides
          canvas={canvas}
          guideX={drag?.guideX ?? null}
          guideY={drag?.guideY ?? null}
        />
      </div>

      {isEmpty ? <LocationMapEmpty /> : null}

      {interactiveRoot ? (
        <>
          {layout ? (
            <p className="text-muted-foreground text-10px pointer-events-none absolute top-2 left-1/2 z-50 hidden -translate-x-1/2 rounded bg-black/55 px-2 py-0.5 text-white shadow-sm md:block">
              {t('scenes.mapShowHint')}
            </p>
          ) : null}
          <LocationMapControls
            zoom={view.zoom}
            onZoomIn={() => zoomBy(MAP_ZOOM_STEP)}
            onZoomOut={() => zoomBy(1 / MAP_ZOOM_STEP)}
            onFit={fit}
          />
        </>
      ) : null}
    </div>
  );
}
