'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { SCENE_CELL_PX } from '@/components/parties/scene-palette';
import { SceneSvg } from '@/components/parties/scene-svg';
import { Input } from '@/components/ui/input';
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
  movePrimitivesInGrid,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  resizePrimitiveInGrid,
  snapCell,
  tokenAtPoint,
  updateLabelText,
  type ResizeCorner,
} from '@/lib/parties/scene-edit';
import type {
  SceneLabelPrimitive,
  ScenePoint,
  ScenePrimitiveRole,
  SceneRecord,
} from '@/lib/parties/scene-types';
import { cn } from '@/lib/utils';

import type { SceneSelection, SceneTool } from './scene-editor-types';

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
  readOnly?: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
}

type DragState =
  | { kind: 'token'; preview: SceneRecord; tokenId: string }
  | {
      kind: 'move';
      preview: SceneRecord;
      primitiveIds: string[];
      start: ScenePoint;
    }
  | { kind: 'draw'; preview: SceneRecord; start: ScenePoint }
  | {
      kind: 'resize';
      preview: SceneRecord;
      primitiveId: string;
      corner: ResizeCorner;
    };

interface LabelEditing {
  id: string;
  text: string;
  left: number;
  top: number;
}

const HANDLE_TOLERANCE = 0.45;

export function SceneCanvas({
  scene,
  tool,
  role,
  selection,
  readOnly = false,
  onChange,
  onSelect,
}: SceneCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  const [labelEditing, setLabelEditing] = useState<LabelEditing | null>(null);
  const [polyPoints, setPolyPoints] = useState<ScenePoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<ScenePoint | null>(null);

  const pointFromEvent = useCallback(
    (event: React.PointerEvent | React.MouseEvent): ScenePoint | null => {
      const element = containerRef.current;
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const width = scene.grid.cols * SCENE_CELL_PX;
      const height = scene.grid.rows * SCENE_CELL_PX;
      const scale = Math.min(rect.width / width, rect.height / height);
      if (!Number.isFinite(scale) || scale <= 0) return null;
      const offsetX = (rect.width - width * scale) / 2;
      const offsetY = (rect.height - height * scale) / 2;
      return {
        x: (event.clientX - rect.left - offsetX) / scale / SCENE_CELL_PX,
        y: (event.clientY - rect.top - offsetY) / scale / SCENE_CELL_PX,
      };
    },
    [scene.grid.cols, scene.grid.rows],
  );

  const clientFromCell = useCallback(
    (point: ScenePoint): { left: number; top: number } => {
      const element = containerRef.current;
      if (!element) return { left: 0, top: 0 };
      const rect = element.getBoundingClientRect();
      const width = scene.grid.cols * SCENE_CELL_PX;
      const height = scene.grid.rows * SCENE_CELL_PX;
      const scale = Math.min(rect.width / width, rect.height / height);
      if (!Number.isFinite(scale) || scale <= 0) {
        return { left: 0, top: 0 };
      }
      const offsetX = (rect.width - width * scale) / 2;
      const offsetY = (rect.height - height * scale) / 2;
      return {
        left: offsetX + point.x * SCENE_CELL_PX * scale,
        top: offsetY + point.y * SCENE_CELL_PX * scale,
      };
    },
    [scene.grid.cols, scene.grid.rows],
  );

  const selectedIds = selection?.kind === 'primitive' ? selection.ids : [];
  const selectedPrimitives = scene.primitives.filter((primitive) =>
    selectedIds.includes(primitive.id),
  );
  const singleResizable =
    selectedPrimitives.length === 1 &&
    (selectedPrimitives[0].kind === 'rect' ||
      selectedPrimitives[0].kind === 'ellipse')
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
        setPolyPoints([]);
        setHoverPoint(null);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setPolyPoints((current) => current.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
        onSelect({ kind: 'token', id: token.id });
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ kind: 'token', preview: scene, tokenId: token.id });
        setPreviewScene(scene);
        return;
      }

      const primitive = primitiveAtPoint(scene, point, 0.2);
      if (primitive) {
        if (event.shiftKey) {
          const next = selectedIds.includes(primitive.id)
            ? selectedIds.filter((id) => id !== primitive.id)
            : [...selectedIds, primitive.id];
          onSelect(next.length === 0 ? null : { kind: 'primitive', ids: next });
          return;
        }
        const ids = selectedIds.includes(primitive.id)
          ? selectedIds
          : [primitive.id];
        onSelect({ kind: 'primitive', ids });
        if (primitive.kind !== 'label') {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({
            kind: 'move',
            preview: scene,
            primitiveIds: ids,
            start: snapped,
          });
          setPreviewScene(scene);
        }
        return;
      }
      if (!event.shiftKey) onSelect(null);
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

    if (drag.kind === 'move') {
      const target = clampScenePoint(point, scene.grid);
      setPreviewScene(
        movePrimitivesInGrid(
          drag.preview,
          drag.primitiveIds,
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
    if (!primitive || primitive.kind !== 'label') return;
    const label: SceneLabelPrimitive = primitive;
    onSelect({ kind: 'primitive', ids: [label.id] });
    setLabelEditing({
      id: label.id,
      text: label.text,
      ...clientFromCell({ x: label.x, y: label.y }),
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

  const rendered = previewScene ?? scene;
  const shown = previewPolygon
    ? { ...rendered, primitives: [...rendered.primitives, previewPolygon] }
    : rendered;

  const resizeHandlePoints = handlePoints
    ? (Object.keys(handlePoints) as ResizeCorner[]).map(
        (corner) => handlePoints[corner],
      )
    : [];

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      role="application"
      aria-label={t('scenes.sceneSection')}
      className={cn(
        'relative touch-none overflow-hidden rounded-lg',
        readOnly && 'pointer-events-none',
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={(event) => {
        if (event.buttons === 0) finishDrag();
      }}
      onDoubleClick={handleDoubleClick}
    >
      <SceneSvg
        scene={shown}
        selectedPrimitiveIds={selectedIds}
        resizeHandles={readOnly ? undefined : resizeHandlePoints}
      />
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
      {readOnly ? null : (
        <p className="text-muted-foreground bg-card/80 pointer-events-none absolute bottom-2 left-2 rounded px-2 py-1 text-[11px]">
          {polyPoints.length > 0
            ? t('scenes.polygonHint')
            : t('scenes.canvasHint')}
        </p>
      )}
    </div>
  );
}
