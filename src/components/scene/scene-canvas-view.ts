'use client';

import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

import type { SceneGrid } from '@/lib/scene';

import { beginPan, type PanDrag } from './scene-canvas-gestures';
import {
  canvasMetrics,
  clampPan,
  type CanvasMetrics,
} from './scene-canvas-math';
import type { SceneView } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE CANVAS VIEW ──────────────────────────────────────────
 * Камера канваса сверх того, что уже умеет `scene-canvas-math`: панорама
 * read-only просмотра с любой точки карты, поджим восстановленного вида и
 * зум кнопками просмотрщика. В редакторе панорама по-прежнему живёт только
 * на руке, пробеле и средней кнопке, поэтому `panOnDrag` здесь не участвует.
 * На вписанном масштабе (zoom <= 1) двигать нечего — карта целиком в кадре,
 * и жест не должен уводить её за край; тот же порог у карты локации.
 */
export const READ_ONLY_PAN_MIN_ZOOM = 1;

/** Read-only просмотр: левая кнопка или палец по любой точке начинает панораму. */
export function beginReadOnlyPan(
  event: PointerEvent<HTMLDivElement>,
  view: SceneView,
  panOnDrag: boolean,
): PanDrag | null {
  if (!panOnDrag || event.button !== 0) return null;
  if (view.zoom <= READ_ONLY_PAN_MIN_ZOOM) return null;
  return beginPan(event, view);
}

/** Сдвиг панорамы от точки старта с клампом по контейнеру. */
export function panViewFromDrag(
  drag: PanDrag,
  event: { clientX: number; clientY: number },
  view: SceneView,
  metrics: CanvasMetrics | null,
  grid: SceneGrid,
): SceneView {
  return clampPan(
    {
      zoom: view.zoom,
      panX: drag.panX + (event.clientX - drag.startClientX),
      panY: drag.panY + (event.clientY - drag.startClientY),
    },
    metrics,
    grid,
  );
}

/**
 * Зум кнопками просмотрщика: на вписанном масштабе карта центрируется, а на
 * увеличенном панорама поджимается по контейнеру. Иначе панорама после
 * уменьшения могла бы увести карту за кадр, а на 100% — оставить её сдвинутой
 * там, где панорама уже не работает.
 */
export function zoomView(
  current: SceneView,
  zoom: number,
  metrics: CanvasMetrics | null,
  grid: SceneGrid,
): SceneView {
  if (zoom <= READ_ONLY_PAN_MIN_ZOOM) return { zoom, panX: 0, panY: 0 };
  return clampPan({ ...current, zoom }, metrics, grid);
}

/** Колесо в просмотрщике: на вписанном масштабе панорама возвращается в центр. */
export function zeroPanAtFit(view: SceneView): SceneView {
  return view.zoom <= READ_ONLY_PAN_MIN_ZOOM
    ? { ...view, panX: 0, panY: 0 }
    : view;
}

/**
 * Поджать восстановленную из хранилища камеру, как только контейнер измерен:
 * она могла быть снята на другом размере окна. Пока метрик нет (нулевой или
 * скрытый контейнер), вид остаётся как есть.
 */
export function useClampedSceneView({
  containerRef,
  overlayMetrics,
  grid,
  sceneId,
  view,
  onViewChange,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  overlayMetrics: CanvasMetrics | null;
  grid: SceneGrid;
  sceneId: string;
  view: SceneView;
  onViewChange: (view: SceneView) => void;
}): void {
  const clampedSceneRef = useRef<string | null>(null);
  useEffect(() => {
    if (clampedSceneRef.current === sceneId) return;
    const currentMetrics =
      canvasMetrics(containerRef.current, grid) ?? overlayMetrics;
    if (!currentMetrics) return;
    clampedSceneRef.current = sceneId;
    const clamped = clampPan(view, currentMetrics, grid);
    if (clamped.panX !== view.panX || clamped.panY !== view.panY) {
      onViewChange(clamped);
    }
  }, [containerRef, grid, onViewChange, overlayMetrics, sceneId, view]);
}
