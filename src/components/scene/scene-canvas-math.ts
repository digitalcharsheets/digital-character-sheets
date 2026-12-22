'use client';

import { useEffect, useState, type RefObject } from 'react';

import { SCENE_CELL_PX, type SceneGrid, type ScenePoint } from '@/lib/scene';

import {
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE CANVAS MATH ──────────────────────────────────────────
 * Геометрия канваса, общая для редактора и экрана ведения: вписывание карты
 * в контейнер, перевод координат указателя в клетки и обратно, ограничение
 * панорамы. Раньше это жило только в `scene-canvas`; run-режим обязан считать
 * точки так же, иначе токен под курсором «прыгал» бы между экранами.
 *
 * Координаты считаются с учётом `preserveAspectRatio: meet`: карта
 * вписывается в контейнер с полями, и без поправки на letterbox токен прыгал
 * бы мимо курсора.
 */

/** Поле вокруг сетки: крайние ручки не прилипают к границе контейнера. */
export const CANVAS_PADDING = 14;

/**
 * Радиус захвата токена пальцем/пером в CSS-пикселях. Палец шире токена
 * (на планшете 1×1 — 25–35 px), поэтому без допуска касание рядом с кружком
 * уходило в панораму карты. Мышь остаётся точной: ей допуск не нужен.
 */
export const TOUCH_TOKEN_HIT_PX = 22;

/**
 * Допуск попадания в токен в клетках сцены для текущего масштаба карты:
 * CSS-пиксели переводятся через `fit * zoom * SCENE_CELL_PX`.
 */
export function tokenHitTolerance(
  pointerType: string,
  metrics: CanvasMetrics | null,
  view: SceneView,
): number {
  if (pointerType === 'mouse' || !metrics) return 0;
  const cellPx = SCENE_CELL_PX * metrics.fit * view.zoom;
  return cellPx > 0 ? TOUCH_TOKEN_HIT_PX / cellPx : 0;
}

export interface CanvasMetrics {
  rect: DOMRect;
  fit: number;
  offsetX: number;
  offsetY: number;
  cx: number;
  cy: number;
}

export function clampZoom(zoom: number): number {
  return Math.min(SCENE_ZOOM_MAX, Math.max(SCENE_ZOOM_MIN, zoom));
}

/** Метрики вписывания карты в контейнер; `null` — контейнер ещё не измерен. */
export function canvasMetrics(
  element: HTMLElement | null,
  grid: SceneGrid,
): CanvasMetrics | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const width = grid.cols * SCENE_CELL_PX;
  const height = grid.rows * SCENE_CELL_PX;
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
}

/** Точка указателя (clientX/clientY) в клетках сцены с учётом зума и панорамы. */
export function cellPointFromClient(
  event: { clientX: number; clientY: number },
  metrics: CanvasMetrics | null,
  view: SceneView,
): ScenePoint | null {
  if (!metrics) return null;
  const localX =
    metrics.cx +
    (event.clientX - metrics.rect.left - metrics.cx - view.panX) / view.zoom;
  const localY =
    metrics.cy +
    (event.clientY - metrics.rect.top - metrics.cy - view.panY) / view.zoom;
  return {
    x: (localX - metrics.offsetX) / metrics.fit / SCENE_CELL_PX,
    y: (localY - metrics.offsetY) / metrics.fit / SCENE_CELL_PX,
  };
}

/** Клетка сцены → координаты внутри контейнера канваса (для оверлеев). */
export function clientFromCellPoint(
  point: ScenePoint,
  metrics: CanvasMetrics | null,
  view: SceneView,
): { left: number; top: number } {
  if (!metrics) return { left: 0, top: 0 };
  const localX = metrics.offsetX + point.x * SCENE_CELL_PX * metrics.fit;
  const localY = metrics.offsetY + point.y * SCENE_CELL_PX * metrics.fit;
  return {
    left: metrics.cx + (localX - metrics.cx) * view.zoom + view.panX,
    top: metrics.cy + (localY - metrics.cy) * view.zoom + view.panY,
  };
}

/**
 * Не даём утащить карту за край: минимум 40 px сцены остаётся в кадре.
 * Иначе после панорамирования или зума «поле пропадает» и мастер думает,
 * что сцена потерялась.
 */
export function clampPan(
  next: SceneView,
  metrics: CanvasMetrics | null,
  grid: SceneGrid,
): SceneView {
  if (!metrics) return next;
  const mapWidth = grid.cols * SCENE_CELL_PX * metrics.fit * next.zoom;
  const mapHeight = grid.rows * SCENE_CELL_PX * metrics.fit * next.zoom;
  const margin = 40;
  const maxX = Math.max(0, (metrics.rect.width + mapWidth) / 2 - margin);
  const maxY = Math.max(0, (metrics.rect.height + mapHeight) / 2 - margin);
  return {
    ...next,
    panX: Math.min(maxX, Math.max(-maxX, next.panX)),
    panY: Math.min(maxY, Math.max(-maxY, next.panY)),
  };
}

/**
 * Позиция маркера перехода в координатах контейнера карты. Точка остаётся на
 * своей клетке, но центр маркера прижимается к краям контейнера: иначе
 * подпись у края карты обрезалась бы `overflow-hidden` (особенно на
 * телефоне, где карта маленькая).
 */
export function portalMarkerPosition(
  point: ScenePoint,
  metrics: CanvasMetrics,
  view: SceneView,
): { left: number; top: number } {
  const base = clientFromCellPoint(point, metrics, view);
  const marginX = Math.min(72, metrics.rect.width / 2);
  const marginY = Math.min(16, metrics.rect.height / 2);
  return {
    left: Math.min(
      Math.max(base.left, marginX),
      Math.max(marginX, metrics.rect.width - marginX),
    ),
    top: Math.min(
      Math.max(base.top, marginY),
      Math.max(marginY, metrics.rect.height - marginY),
    ),
  };
}

/** Зум колесом к курсору: точка под указателем остаётся на месте. */
export function zoomAtClient(
  event: { clientX: number; clientY: number; deltaY: number },
  metrics: CanvasMetrics,
  view: SceneView,
  grid: SceneGrid,
): SceneView {
  const localX =
    metrics.cx +
    (event.clientX - metrics.rect.left - metrics.cx - view.panX) / view.zoom;
  const localY =
    metrics.cy +
    (event.clientY - metrics.rect.top - metrics.cy - view.panY) / view.zoom;
  const zoom = clampZoom(view.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
  return clampPan(
    {
      zoom,
      panX:
        event.clientX -
        metrics.rect.left -
        metrics.cx -
        (localX - metrics.cx) * zoom,
      panY:
        event.clientY -
        metrics.rect.top -
        metrics.cy -
        (localY - metrics.cy) * zoom,
    },
    metrics,
    grid,
  );
}

/**
 * Метрики вписывания карты как состояние: нужны оверлеям (маркеры переходов),
 * которые позиционируются поверх карты в координатах контейнера и должны
 * пересчитываться при изменении размера. Для событий указателя метрики
 * по-прежнему считаются на месте — там важна свежесть кадра.
 */
export function useCanvasMetrics(
  containerRef: RefObject<HTMLDivElement | null>,
  grid: SceneGrid,
): CanvasMetrics | null {
  const [metrics, setMetrics] = useState<CanvasMetrics | null>(null);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setMetrics(canvasMetrics(element, grid));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [containerRef, grid]);
  return metrics;
}
