'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { X } from 'lucide-react';

import {
  SCENE_CELL_PX,
  SCENE_PALETTE,
} from '@/components/parties/scene-palette';
import { SceneSvg } from '@/components/parties/scene-svg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import {
  addPrimitive,
  addToken,
  clampScenePoint,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  marqueeRect,
  marqueeSelection,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  primitiveIdsOf,
  resizePrimitiveInGrid,
  selectionBounds,
  selectionCount,
  snapCell,
  togglePrimitiveInSelection,
  toggleTokenInSelection,
  tokenAtPoint,
  tokenIdsOf,
  translateSelectionInGrid,
  updateLabelText,
  updateShapeGeometry,
  updateShapeRole,
  type ResizeCorner,
  type SceneLabelPrimitive,
  type ScenePoint,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import {
  SCENE_ROLES,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneSelection,
  type SceneTool,
  type SceneView,
} from './scene-editor-types';
import { renderModelFromRecord } from './scene-render';

/**
 * ─── LANDMARK: SCENE CANVAS ───────────────────────────────────────────────
 * Канвас редактора: та же векторная карта, что на экране игроков, плюс
 * указатель. Превью протяжки и перетаскивания живёт локально, а `onChange`
 * вызывается один раз по завершении жеста — иначе undo-стек получал бы по
 * кадру на каждое движение мыши.
 *
 * Прямоугольник и эллипс рисуются протяжкой, полигон и линия — кликами
 * (Enter/двойной клик завершает, Escape отменяет, Backspace убирает точку).
 * Выбранная фигура тянется целиком; Shift+клик добавляет её к выбору, а у
 * одной выбранной фигуры появляются угловые ручки масштаба. Роль поверхности
 * приходит из тулбара: геометрия и смысл разделены.
 *
 * Координаты считаются с учётом `preserveAspectRatio: meet`: карта
 * вписывается в контейнер с полями, и без поправки на letterbox токен прыгал
 * бы мимо курсора. Текст SVG не перехватывает указатель (см. `SceneSvg`),
 * поэтому подписи не выделяются при перетаскивании.
 */

interface SceneCanvasProps {
  scene: SceneRecord;
  tool: SceneTool;
  role: ScenePrimitiveRole;
  selection: SceneSelection;
  view: SceneView;
  readOnly?: boolean;
  /**
   * Разрешить зум колесом в read-only просмотре. Превью в карточке и макет
   * экрана колесо не перехватывают, а полноэкранный просмотрщик — да: там
   * это единственный способ приблизить карту без кнопок.
   */
  wheelZoom?: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
  onViewChange: (view: SceneView) => void;
  /** memberId → цвет профиля (PC-токены в редакторе). */
  memberColors?: Record<string, string>;
}

type DragState =
  | { kind: 'token'; preview: SceneRecord; tokenId: string }
  | {
      kind: 'move';
      preview: SceneRecord;
      selection: SceneSelection;
      start: ScenePoint;
    }
  | {
      kind: 'marquee';
      start: ScenePoint;
      current: ScenePoint;
    }
  | { kind: 'draw'; preview: SceneRecord; start: ScenePoint }
  | {
      kind: 'resize';
      preview: SceneRecord;
      primitiveId: string;
      corner: ResizeCorner;
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      panX: number;
      panY: number;
    };

interface LabelEditing {
  id: string;
  text: string;
  left: number;
  top: number;
}

const KIND_LABELS_CANVAS: Record<
  'rect' | 'ellipse' | 'polygon' | 'polyline',
  | 'scenes.toolRect'
  | 'scenes.toolEllipse'
  | 'scenes.toolPolygon'
  | 'scenes.toolLine'
> = {
  rect: 'scenes.toolRect',
  ellipse: 'scenes.toolEllipse',
  polygon: 'scenes.toolPolygon',
  polyline: 'scenes.toolLine',
};

const ROLE_LABELS_CANVAS = {
  floor: 'scenes.roleFloor',
  wall: 'scenes.roleWall',
  door: 'scenes.roleDoor',
  water: 'scenes.roleWater',
  hazard: 'scenes.roleHazard',
  decor: 'scenes.roleDecor',
} as const;

const HANDLE_TOLERANCE = 0.45;
/** Поле вокруг сетки: крайние ручки не прилипают к границе контейнера. */
const CANVAS_PADDING = 14;

function clampZoom(zoom: number): number {
  return Math.min(SCENE_ZOOM_MAX, Math.max(SCENE_ZOOM_MIN, zoom));
}

export function SceneCanvas({
  scene,
  tool,
  role,
  selection,
  view,
  readOnly = false,
  wheelZoom = false,
  onChange,
  onSelect,
  onViewChange,
  memberColors,
}: SceneCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  const [labelEditing, setLabelEditing] = useState<LabelEditing | null>(null);
  const [shapeEditing, setShapeEditing] = useState<{
    id: string;
    left: number;
    top: number;
  } | null>(null);
  const [polyPoints, setPolyPoints] = useState<ScenePoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<ScenePoint | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const metrics = useCallback(() => {
    const element = containerRef.current;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const width = scene.grid.cols * SCENE_CELL_PX;
    const height = scene.grid.rows * SCENE_CELL_PX;
    const innerWidth = rect.width - CANVAS_PADDING * 2;
    const innerHeight = rect.height - CANVAS_PADDING * 2;
    const fit = Math.min(innerWidth / width, innerHeight / height);
    if (!Number.isFinite(fit) || fit <= 0) return null;
    return {
      rect,
      fit,
      offsetX: CANVAS_PADDING + (innerWidth - width * fit) / 2,
      offsetY: CANVAS_PADDING + (innerHeight - height * fit) / 2,
      cx: rect.width / 2,
      cy: rect.height / 2,
    };
  }, [scene.grid.cols, scene.grid.rows]);

  /**
   * Не даём утащить карту за край: минимум 40 px сцены остаётся в кадре.
   * Иначе после панорамирования или зума «поле пропадает» и мастер думает,
   * что сцена потерялась.
   */
  const clampPan = useCallback(
    (next: SceneView): SceneView => {
      const m = metrics();
      if (!m) return next;
      const mapWidth = scene.grid.cols * SCENE_CELL_PX * m.fit * next.zoom;
      const mapHeight = scene.grid.rows * SCENE_CELL_PX * m.fit * next.zoom;
      const margin = 40;
      const maxX = Math.max(0, (m.rect.width + mapWidth) / 2 - margin);
      const maxY = Math.max(0, (m.rect.height + mapHeight) / 2 - margin);
      return {
        ...next,
        panX: Math.min(maxX, Math.max(-maxX, next.panX)),
        panY: Math.min(maxY, Math.max(-maxY, next.panY)),
      };
    },
    [metrics, scene.grid.cols, scene.grid.rows],
  );

  const pointFromEvent = useCallback(
    (
      event: React.PointerEvent | React.MouseEvent | WheelEvent,
    ): ScenePoint | null => {
      const m = metrics();
      if (!m) return null;
      const localX =
        m.cx + (event.clientX - m.rect.left - m.cx - view.panX) / view.zoom;
      const localY =
        m.cy + (event.clientY - m.rect.top - m.cy - view.panY) / view.zoom;
      return {
        x: (localX - m.offsetX) / m.fit / SCENE_CELL_PX,
        y: (localY - m.offsetY) / m.fit / SCENE_CELL_PX,
      };
    },
    [metrics, view],
  );

  const clientFromCell = useCallback(
    (point: ScenePoint): { left: number; top: number } => {
      const m = metrics();
      if (!m) return { left: 0, top: 0 };
      const localX = m.offsetX + point.x * SCENE_CELL_PX * m.fit;
      const localY = m.offsetY + point.y * SCENE_CELL_PX * m.fit;
      return {
        left: m.cx + (localX - m.cx) * view.zoom + view.panX,
        top: m.cy + (localY - m.cy) * view.zoom + view.panY,
      };
    },
    [metrics, view],
  );

  // Колесо над картой зумит к курсору и не скроллит страницу. Нативный
  // слушатель с passive:false, потому что React вешает wheel пассивно.
  useEffect(() => {
    const element = containerRef.current;
    if (!element || (readOnly && !wheelZoom)) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const m = metrics();
      if (!m) return;
      const localX =
        m.cx + (event.clientX - m.rect.left - m.cx - view.panX) / view.zoom;
      const localY =
        m.cy + (event.clientY - m.rect.top - m.cy - view.panY) / view.zoom;
      const zoom = clampZoom(view.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
      onViewChange(
        clampPan({
          zoom,
          panX: event.clientX - m.rect.left - m.cx - (localX - m.cx) * zoom,
          panY: event.clientY - m.rect.top - m.cy - (localY - m.cy) * zoom,
        }),
      );
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [clampPan, metrics, onViewChange, readOnly, view, wheelZoom]);

  // Space включает панорамирование, но только когда фокус не в поле ввода:
  // иначе пробел в названии сцены/метки перестал бы печататься.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => target !== document.body;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTyping(event.target)) return;
      event.preventDefault();
      setSpacePressed(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const selectedIds = primitiveIdsOf(selection);
  const selectedTokenIds = tokenIdsOf(selection);
  const groupBounds =
    selectionCount(selection) > 1 ? selectionBounds(scene, selection) : null;
  const selectedPrimitives = scene.primitives.filter((primitive) =>
    selectedIds.includes(primitive.id),
  );
  const singleResizable =
    selectedPrimitives.length === 1 &&
    (selectedPrimitives[0].kind === 'rect' ||
      selectedPrimitives[0].kind === 'ellipse' ||
      selectedPrimitives[0].kind === 'label')
      ? selectedPrimitives[0]
      : null;
  const resizeBounds = singleResizable
    ? primitiveBounds(singleResizable)
    : null;
  const handlePoints: Record<ResizeCorner, ScenePoint> | null = resizeBounds
    ? {
        nw: { x: resizeBounds.x, y: resizeBounds.y },
        ne: { x: resizeBounds.x + resizeBounds.w, y: resizeBounds.y },
        se: {
          x: resizeBounds.x + resizeBounds.w,
          y: resizeBounds.y + resizeBounds.h,
        },
        sw: { x: resizeBounds.x, y: resizeBounds.y + resizeBounds.h },
      }
    : null;

  const finishPolygon = useCallback(
    (points: ScenePoint[] = polyPoints) => {
      if (points.length < 2) {
        setPolyPoints([]);
        return;
      }
      const primitive =
        tool === 'polygon'
          ? makePolygon(points, role)
          : makePolyline(points, role);
      setPolyPoints([]);
      setHoverPoint(null);
      onSelect({ kind: 'primitive', ids: [primitive.id] });
      onChange(addPrimitive(scene, primitive));
    },
    [onChange, onSelect, polyPoints, role, scene, tool],
  );

  useEffect(() => {
    if (polyPoints.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        finishPolygon();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPolyPoints([]);
        setHoverPoint(null);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setPolyPoints((current) => current.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [finishPolygon, polyPoints.length]);

  const commitLabelEditing = useCallback(
    (value?: string) => {
      if (!labelEditing) return;
      const text = (value ?? labelEditing.text).trim();
      const current = previewScene ?? scene;
      setLabelEditing(null);
      if (text.length === 0) return;
      onChange(updateLabelText(current, labelEditing.id, text));
    },
    [labelEditing, onChange, previewScene, scene],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (
      event.button === 1 ||
      (event.button === 0 && (spacePressed || tool === 'hand'))
    ) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        kind: 'pan',
        startClientX: event.clientX,
        startClientY: event.clientY,
        panX: view.panX,
        panY: view.panY,
      });
      return;
    }
    if ((event.target as HTMLElement).closest('[data-label-editor]')) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);

    if (tool === 'select') {
      // Ручки масштаба проверяются раньше фигур: они поверх карты.
      if (singleResizable && handlePoints) {
        for (const corner of ['nw', 'ne', 'se', 'sw'] as ResizeCorner[]) {
          const handle = handlePoints[corner];
          if (
            Math.hypot(point.x - handle.x, point.y - handle.y) <=
            HANDLE_TOLERANCE
          ) {
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({
              kind: 'resize',
              preview: scene,
              primitiveId: singleResizable.id,
              corner,
            });
            setPreviewScene(scene);
            return;
          }
        }
      }

      const token = tokenAtPoint(scene, point);
      if (token) {
        if (event.shiftKey) {
          onSelect(toggleTokenInSelection(selection, token.id));
          return;
        }
        const inGroup =
          selection !== null &&
          selectionCount(selection) > 1 &&
          selectedTokenIds.includes(token.id);
        const nextSelection: SceneSelection = inGroup
          ? selection
          : { kind: 'token', id: token.id };
        onSelect(nextSelection);
        event.currentTarget.setPointerCapture(event.pointerId);
        if (inGroup) {
          setDrag({
            kind: 'move',
            preview: scene,
            selection: nextSelection,
            start: snapped,
          });
        } else {
          setDrag({ kind: 'token', preview: scene, tokenId: token.id });
        }
        setPreviewScene(scene);
        return;
      }

      const primitive = primitiveAtPoint(scene, point, 0.2);
      if (primitive) {
        if (event.shiftKey) {
          onSelect(togglePrimitiveInSelection(selection, primitive.id));
          return;
        }
        const inGroup =
          selection !== null &&
          selectionCount(selection) > 1 &&
          selectedIds.includes(primitive.id);
        const nextSelection: SceneSelection = inGroup
          ? selection
          : { kind: 'primitive', ids: [primitive.id] };
        onSelect(nextSelection);
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({
          kind: 'move',
          preview: scene,
          selection: nextSelection,
          start: snapped,
        });
        setPreviewScene(scene);
        return;
      }
      // Пустое место: тянем рамку выделения, а не просто сбрасываем выбор.
      if (!event.shiftKey) onSelect(null);
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'marquee', start: snapped, current: snapped });
      return;
    }

    if (tool === 'rect' || tool === 'ellipse') {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'draw', preview: scene, start: snapped });
      setPreviewScene(scene);
      return;
    }

    if (tool === 'polygon' || tool === 'line') {
      const closePolygon =
        tool === 'polygon' &&
        polyPoints.length >= 3 &&
        Math.hypot(snapped.x - polyPoints[0].x, snapped.y - polyPoints[0].y) <=
          0.5;
      if (closePolygon) {
        finishPolygon();
        return;
      }
      setPolyPoints((current) => [...current, snapped]);
      setHoverPoint(snapped);
      return;
    }

    if (tool === 'label') {
      const primitive = makeLabel(scene.grid, snapped, t('scenes.toolLabel'));
      onChange(addPrimitive(scene, primitive));
      onSelect({ kind: 'primitive', ids: [primitive.id] });
      return;
    }

    if (tool === 'token') {
      const token = makeToken(scene.grid, snapped, {
        kind: 'enemy',
        label: t('scenes.toolToken'),
      });
      onChange(addToken(scene, token));
      onSelect({ kind: 'token', id: token.id });
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag?.kind === 'pan') {
      onViewChange(
        clampPan({
          zoom: view.zoom,
          panX: drag.panX + (event.clientX - drag.startClientX),
          panY: drag.panY + (event.clientY - drag.startClientY),
        }),
      );
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;

    if (polyPoints.length > 0) {
      setHoverPoint(clampScenePoint(point, scene.grid));
    }
    if (!drag) return;

    if (drag.kind === 'token') {
      setPreviewScene(
        moveToken(drag.preview, drag.tokenId, {
          x: snapCell(point.x),
          y: snapCell(point.y),
        }),
      );
      return;
    }

    if (drag.kind === 'marquee') {
      setDrag({ ...drag, current: clampScenePoint(point, scene.grid) });
      return;
    }

    if (drag.kind === 'move') {
      const target = clampScenePoint(point, scene.grid);
      setPreviewScene(
        translateSelectionInGrid(
          drag.preview,
          drag.selection,
          target.x - drag.start.x,
          target.y - drag.start.y,
        ),
      );
      return;
    }

    if (drag.kind === 'resize') {
      setPreviewScene(
        resizePrimitiveInGrid(
          drag.preview,
          drag.primitiveId,
          drag.corner,
          point,
        ),
      );
      return;
    }

    const factory = tool === 'ellipse' ? makeEllipse : makeRect;
    const shape = factory(drag.preview.grid, drag.start, point, role);
    if (!shape) {
      setPreviewScene(drag.preview);
      return;
    }
    setPreviewScene(addPrimitive(drag.preview, shape));
  };

  const finishDrag = () => {
    if (!drag) return;
    if (drag.kind === 'pan') {
      setDrag(null);
      return;
    }
    if (drag.kind === 'marquee') {
      const rect = marqueeRect(drag.start, drag.current, scene.grid);
      onSelect(marqueeSelection(scene, rect));
      setDrag(null);
      return;
    }
    const next = previewScene;
    setDrag(null);
    setPreviewScene(null);
    if (next && next !== drag.preview) onChange(next);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (polyPoints.length >= 2) {
      const points = polyPoints.slice(0, -1);
      finishPolygon(points.length >= 2 ? points : polyPoints);
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    const primitive = primitiveAtPoint(scene, point, 0.2);
    if (!primitive) return;
    onSelect({ kind: 'primitive', ids: [primitive.id] });
    if (primitive.kind === 'label') {
      const label: SceneLabelPrimitive = primitive;
      setLabelEditing({
        id: label.id,
        text: label.text,
        ...clientFromCell({ x: label.x, y: label.y }),
      });
      return;
    }
    if (primitive.kind !== 'rect' && primitive.kind !== 'ellipse') return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setShapeEditing({
      id: primitive.id,
      left: Math.max(
        8,
        Math.min(event.clientX - rect.left + 8, rect.width - 250),
      ),
      top: Math.max(
        8,
        Math.min(event.clientY - rect.top + 8, rect.height - 150),
      ),
    });
  };

  const previewPolygon =
    polyPoints.length > 0
      ? tool === 'polygon'
        ? makePolygon(
            hoverPoint ? [...polyPoints, hoverPoint] : polyPoints,
            role,
          )
        : makePolyline(
            hoverPoint ? [...polyPoints, hoverPoint] : polyPoints,
            role,
          )
      : null;

  useEffect(() => {
    if (!shapeEditing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setShapeEditing(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shapeEditing]);

  const shapeTarget = shapeEditing
    ? scene.primitives.find((primitive) => primitive.id === shapeEditing.id)
    : null;

  const rendered = previewScene ?? scene;
  const shown = previewPolygon
    ? { ...rendered, primitives: [...rendered.primitives, previewPolygon] }
    : rendered;
  const renderScene = useMemo(
    () => renderModelFromRecord(shown, memberColors),
    [shown, memberColors],
  );

  const resizeHandlePoints = handlePoints
    ? (Object.keys(handlePoints) as ResizeCorner[]).map(
        (corner) => handlePoints[corner],
      )
    : [];

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      data-polygon-active={polyPoints.length > 0 ? 'true' : undefined}
      role="application"
      style={{
        backgroundColor:
          scene.background === 'paper'
            ? SCENE_PALETTE.paperBase
            : scene.background === 'stone-dark'
              ? SCENE_PALETTE.mapBase
              : undefined,
      }}
      aria-label={t('scenes.sceneSection')}
      className={cn(
        'relative h-full w-full touch-none overflow-hidden rounded-lg',
        readOnly && !wheelZoom && 'pointer-events-none',
        (tool === 'hand' || spacePressed) &&
          (drag?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'),
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={(event) => {
        if (event.buttons === 0) finishDrag();
      }}
      onAuxClick={(event) => event.preventDefault()}
      onDoubleClick={handleDoubleClick}
    >
      <div
        className="absolute"
        style={{
          inset: CANVAS_PADDING,
          transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
          transformOrigin: 'center',
        }}
      >
        <SceneSvg
          scene={renderScene}
          selectedPrimitiveIds={selectedIds}
          selectedTokenIds={selectedTokenIds}
          resizeHandles={readOnly ? undefined : resizeHandlePoints}
        />
        {drag?.kind === 'marquee'
          ? (() => {
              const rect = marqueeRect(drag.start, drag.current, scene.grid);
              return (
                <div
                  className="border-primary bg-primary/10 pointer-events-none absolute border"
                  style={{
                    left: rect.x * SCENE_CELL_PX,
                    top: rect.y * SCENE_CELL_PX,
                    width: rect.w * SCENE_CELL_PX,
                    height: rect.h * SCENE_CELL_PX,
                  }}
                  data-testid="scene-marquee"
                />
              );
            })()
          : null}
      </div>
      {labelEditing ? (
        <div
          data-label-editor
          className="absolute z-10 w-44 -translate-x-1/2 -translate-y-1/2"
          style={{ left: labelEditing.left, top: labelEditing.top }}
        >
          <Input
            autoFocus
            value={labelEditing.text}
            maxLength={80}
            className="bg-background h-8"
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) =>
              setLabelEditing((current) =>
                current ? { ...current, text: event.target.value } : current,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitLabelEditing();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setLabelEditing(null);
              }
            }}
            onBlur={() => commitLabelEditing()}
          />
        </div>
      ) : null}
      {shapeEditing &&
      shapeTarget &&
      (shapeTarget.kind === 'rect' || shapeTarget.kind === 'ellipse') ? (
        <div
          data-shape-editor
          data-testid="scene-shape-editor"
          className="border-border bg-background absolute z-20 w-60 rounded-lg border p-2 shadow-lg"
          style={{ left: shapeEditing.left, top: shapeEditing.top }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">
              {t(KIND_LABELS_CANVAS[shapeTarget.kind])}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('common.close')}
              data-testid="scene-shape-editor-close"
              onClick={() => setShapeEditing(null)}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(shapeTarget.kind === 'rect'
              ? ([
                  ['x', shapeTarget.x],
                  ['y', shapeTarget.y],
                  ['w', shapeTarget.w],
                  ['h', shapeTarget.h],
                ] as const)
              : ([
                  ['cx', shapeTarget.cx],
                  ['cy', shapeTarget.cy],
                  ['rx', shapeTarget.rx],
                  ['ry', shapeTarget.ry],
                ] as const)
            ).map(([field, value]) => (
              <label key={field} className="space-y-0.5 text-[11px]">
                <span className="text-muted-foreground">
                  {t(`scenes.geometry.${field}`)}
                </span>
                <Input
                  type="number"
                  step={0.5}
                  min={0}
                  value={value}
                  className="h-8"
                  onChange={(event) =>
                    onChange(
                      updateShapeGeometry(scene, shapeTarget.id, {
                        [field]: Number(event.target.value),
                      }),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <div className="mt-1.5 space-y-0.5">
            <span className="text-muted-foreground text-[11px]">
              {t('scenes.roleLabel')}
            </span>
            <Select
              value={shapeTarget.role}
              onValueChange={(value) => {
                if (value === shapeTarget.role) return;
                onChange(
                  updateShapeRole(
                    scene,
                    shapeTarget.id,
                    value as ScenePrimitiveRole,
                  ),
                );
              }}
            >
              <SelectTrigger className="h-8" aria-label={t('scenes.roleLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCENE_ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {t(ROLE_LABELS_CANVAS[role])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-muted-foreground mt-1 text-[10px]">
            {t('scenes.onMapHint')}
          </p>
        </div>
      ) : null}
      {readOnly ? null : (
        <p className="text-muted-foreground bg-card/80 pointer-events-none absolute bottom-2 left-2 rounded px-2 py-1 text-[11px]">
          {polyPoints.length > 0
            ? t('scenes.polygonHint')
            : t('scenes.canvasHint', {
                size: scene.grid.size,
                unit:
                  scene.grid.unit === 'ft'
                    ? t('scenes.unitFt')
                    : t('scenes.unitM'),
              })}
        </p>
      )}
    </div>
  );
}
