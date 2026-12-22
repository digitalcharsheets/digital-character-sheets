'use client';

import {
  marqueeRect,
  SCENE_CELL_PX,
  type SceneGrid,
  type ScenePoint,
} from '@/lib/scene';

import { CANVAS_PADDING, type CanvasMetrics } from './scene-canvas-math';

/**
 * ─── LANDMARK: SCENE MARQUEE OVERLAY ──────────────────────────────────────
 * Визуальная рамка выделения. Точки приходят сырыми (без снапа) и уже
 * ограничены сеткой; перевод в `SCENE_CELL_PX` идёт внутри трансформа
 * канваса (zoom/pan), но с поправкой на вписывание карты: `SceneSvg` рисует
 * сетку с `preserveAspectRatio="meet"` и `fit`/letterbox, поэтому рамка без
 * `fit` и `offsetX/Y` уезжала бы от курсора при `fit ≠ 1` (планшет, узкий
 * контейнер) — см. `canvasMetrics`/`clientFromCellPoint`.
 */
export function SceneMarqueeRect({
  drag,
  grid,
  metrics,
}: {
  drag: { start: ScenePoint; current: ScenePoint };
  grid: SceneGrid;
  metrics: CanvasMetrics | null;
}) {
  const rect = marqueeRect(drag.start, drag.current, grid);
  const fit = metrics?.fit ?? 1;
  const originX = metrics ? metrics.offsetX - CANVAS_PADDING : 0;
  const originY = metrics ? metrics.offsetY - CANVAS_PADDING : 0;
  return (
    <div
      className="border-primary bg-primary/10 pointer-events-none absolute border"
      style={{
        left: originX + rect.x * SCENE_CELL_PX * fit,
        top: originY + rect.y * SCENE_CELL_PX * fit,
        width: rect.w * SCENE_CELL_PX * fit,
        height: rect.h * SCENE_CELL_PX * fit,
      }}
      data-testid="scene-marquee"
    />
  );
}
