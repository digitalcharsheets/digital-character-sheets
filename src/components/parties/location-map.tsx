'use client';

import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

import { MapPin } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import { SCENE_PALETTE, type SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { findPlacementOverlap } from './layout-client';
import { ScenePreview } from './scene-preview';

/**
 * ─── LANDMARK: LOCATION MAP ───────────────────────────────────────────────
 * Мозаика сцен локации на общей сетке. Каждая сцена — отдельное превью
 * `SceneSvg` в доле своей клетки: так сцены разного размера стыкуются без
 * общего merged-рендера, а `cols/rows` остаются у сцены. Токены в обзор не
 * попадают — карта нужна мастеру для навигации, ТВ показывает одну сцену.
 *
 * В режиме расстановки плитка перетаскивается с привязкой к клетке; наложение
 * не допускается ещё до запроса, а стрелки двигают выбранную сцену на клетку.
 * Ошибку пересечения и сохранение обрабатывает обзор: карта только сообщает
 * целевую клетку.
 */
type MapScene = Pick<SceneSummaryView, 'id' | 'name' | 'grid' | 'rev'>;

interface DragInfo {
  sceneId: string;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  previewX: number;
  previewY: number;
  cellW: number;
  cellH: number;
  cols: number;
  rows: number;
  sceneCols: number;
  sceneRows: number;
}

const ARROW_DELTAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface LocationMapProps {
  partyId: string;
  location: Pick<PartyLocationRecord, 'name' | 'background' | 'scenes'>;
  /** Сводки сцен, из которых собирается карта (имя, размер, версия). */
  scenes: readonly MapScene[];
  activeSceneId: string | null;
  /** Мастер на десктопе/планшете: клик показывает сцену, клавиатура работает. */
  interactive?: boolean;
  /** Режим «Расставить сцены»: drag, стрелки и выбор плитки. */
  layout?: boolean;
  selectedSceneId?: string | null;
  onShow?: (sceneId: string) => void;
  onSelect?: (sceneId: string) => void;
  onMove?: (sceneId: string, x: number, y: number) => void;
  onNudge?: (sceneId: string, dx: number, dy: number) => void;
  className?: string;
}

export function LocationMap({
  partyId,
  location,
  scenes,
  activeSceneId,
  interactive = false,
  layout = false,
  selectedSceneId = null,
  onShow,
  onSelect,
  onMove,
  onNudge,
  className,
}: LocationMapProps) {
  const { t } = useTranslation();
  const mapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const [drag, setDrag] = useState<{
    sceneId: string;
    x: number;
    y: number;
  } | null>(null);

  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const placements = location.scenes.filter((placement) =>
    sceneById.has(placement.sceneId),
  );

  if (placements.length === 0) {
    return (
      <div
        data-testid="location-map"
        data-empty="true"
        className={cn(
          'border-border bg-muted/40 flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center',
          className,
        )}
      >
        <MapPin className="text-muted-foreground h-6 w-6" aria-hidden />
        <p className="text-sm font-medium">{t('scenes.locationEmpty')}</p>
        <p className="text-muted-foreground text-xs">
          {t('scenes.locationEmptyHint')}
        </p>
      </div>
    );
  }

  // В расстановке вокруг сцен остаётся запас в две клетки: иначе сцену,
  // занимающую весь текущий холст, некуда сдвинуть перетаскиванием.
  let maxRight = 0;
  let maxBottom = 0;
  for (const placement of placements) {
    const scene = sceneById.get(placement.sceneId);
    if (!scene) continue;
    maxRight = Math.max(maxRight, placement.x + scene.grid.cols);
    maxBottom = Math.max(maxBottom, placement.y + scene.grid.rows);
  }
  const cols = Math.max(1, maxRight + (layout ? 2 : 0));
  const rows = Math.max(1, maxBottom + (layout ? 2 : 0));
  const mapWidth = cols;
  const mapHeight = rows;

  const canDrag = interactive && layout && Boolean(onMove);

  const startDrag = (
    event: PointerEvent<HTMLButtonElement>,
    scene: MapScene,
    x: number,
    y: number,
  ) => {
    if (!canDrag || event.button !== 0) return;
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
      previewX: x,
      previewY: y,
      cellW: rect.width / mapWidth,
      cellH: rect.height / mapHeight,
      cols: mapWidth,
      rows: mapHeight,
      sceneCols: scene.grid.cols,
      sceneRows: scene.grid.rows,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect?.(scene.id);
  };

  const continueDrag = (
    event: PointerEvent<HTMLButtonElement>,
    scene: MapScene,
  ) => {
    const info = dragRef.current;
    if (!info || info.sceneId !== scene.id) return;
    const maxX = Math.max(0, info.cols - info.sceneCols);
    const maxY = Math.max(0, info.rows - info.sceneRows);
    const nextX = Math.min(
      maxX,
      Math.max(
        0,
        Math.round(info.originX + (event.clientX - info.startX) / info.cellW),
      ),
    );
    const nextY = Math.min(
      maxY,
      Math.max(
        0,
        Math.round(info.originY + (event.clientY - info.startY) / info.cellH),
      ),
    );
    if (nextX === info.previewX && nextY === info.previewY) return;
    const blocker = findPlacementOverlap(placements, sceneById, {
      sceneId: scene.id,
      x: nextX,
      y: nextY,
      cols: scene.grid.cols,
      rows: scene.grid.rows,
    });
    // Наложение не показываем даже как предпросмотр: плитка остаётся в
    // последней свободной клетке, пока курсор не уйдёт на свободное место.
    if (blocker) return;
    info.previewX = nextX;
    info.previewY = nextY;
    setDrag({ sceneId: scene.id, x: nextX, y: nextY });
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
    if (info.previewX !== info.originX || info.previewY !== info.originY) {
      onMove?.(scene.id, info.previewX, info.previewY);
    }
  };

  const handleKeyDown = (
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

  return (
    <div
      ref={mapRef}
      data-testid="location-map"
      data-empty="false"
      data-cols={cols}
      data-rows={rows}
      role="group"
      aria-label={t('scenes.mapLabel', { name: location.name })}
      className={cn(
        'border-border relative w-full overflow-hidden rounded-lg border',
        layout && 'select-none',
        className,
      )}
      style={{
        aspectRatio: `${cols} / ${rows}`,
        backgroundColor:
          location.background === 'paper'
            ? SCENE_PALETTE.paperBase
            : SCENE_PALETTE.mapBase,
      }}
    >
      {placements.map((placement) => {
        const scene = sceneById.get(placement.sceneId);
        if (!scene) return null;
        const x = drag?.sceneId === scene.id ? drag.x : placement.x;
        const y = drag?.sceneId === scene.id ? drag.y : placement.y;
        const isActive = scene.id === activeSceneId;
        const isSelected = layout && scene.id === selectedSceneId;
        const isDragging = drag?.sceneId === scene.id;
        const style: CSSProperties = {
          left: `${(x / cols) * 100}%`,
          top: `${(y / rows) * 100}%`,
          width: `${(scene.grid.cols / cols) * 100}%`,
          height: `${(scene.grid.rows / rows) * 100}%`,
        };
        const ringClass = cn(
          isActive && 'ring-primary z-10 ring-2 ring-inset',
          isSelected &&
            !isActive &&
            'ring-foreground/60 z-10 ring-2 ring-inset',
          isDragging && 'z-20 opacity-80',
        );
        const content = (
          <>
            <ScenePreview
              partyId={partyId}
              sceneId={scene.id}
              rev={scene.rev}
              hideTokens
            />
            <span className="pointer-events-none absolute top-1 left-1 z-10 max-w-[65%] truncate rounded bg-black/70 px-1.5 py-0.5 text-[10px] leading-tight font-semibold tracking-wide text-white uppercase">
              {scene.name}
            </span>
            {isActive ? (
              <span className="bg-success-soft text-success-soft-foreground pointer-events-none absolute top-1 right-1 z-10 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] leading-tight font-semibold shadow-sm">
                <span
                  className="bg-success h-1.5 w-1.5 rounded-full"
                  aria-hidden
                />
                {t('scenes.onTv')}
              </span>
            ) : null}
          </>
        );
        const label = isActive
          ? t('scenes.mapTileOnTv', {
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
            className={cn('absolute overflow-hidden', ringClass)}
            style={style}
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
                  aria-label={label}
                  aria-pressed={layout ? undefined : isActive}
                  className={cn(
                    'absolute inset-0 block! h-full! w-full! rounded-none! border-0! bg-transparent! p-0! text-transparent hover:bg-transparent! focus-visible:ring-offset-0! focus-visible:ring-inset',
                    interactive && !layout && 'cursor-pointer',
                    canDrag &&
                      'cursor-grab touch-none select-none active:cursor-grabbing',
                  )}
                  onFocus={layout ? () => onSelect?.(scene.id) : undefined}
                  onClick={() =>
                    layout ? onSelect?.(scene.id) : onShow?.(scene.id)
                  }
                  onKeyDown={
                    layout ? (event) => handleKeyDown(event, scene) : undefined
                  }
                  onPointerDown={
                    canDrag
                      ? (event) =>
                          startDrag(event, scene, placement.x, placement.y)
                      : undefined
                  }
                  onPointerMove={
                    canDrag ? (event) => continueDrag(event, scene) : undefined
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
                className="relative block h-full w-full"
              >
                {content}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Размер холста, который займут сцены локации: для подписи «cols×rows». */
export function locationCanvasSize(
  scenes: readonly MapScene[],
  placements: readonly { sceneId: string; x: number; y: number }[],
): { cols: number; rows: number } {
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  let cols = 0;
  let rows = 0;
  for (const placement of placements) {
    const scene = sceneById.get(placement.sceneId);
    if (!scene) continue;
    cols = Math.max(cols, placement.x + scene.grid.cols);
    rows = Math.max(rows, placement.y + scene.grid.rows);
  }
  return { cols, rows };
}
