'use client';

import {
  marqueeRect,
  SCENE_CELL_PX,
  type SceneGrid,
  type ScenePoint,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE MARQUEE OVERLAY ──────────────────────────────────────
 * Визуальная рамка выделения. Точки приходят сырыми (без снапа) и уже
 * ограничены сеткой; перевод в `SCENE_CELL_PX` идёт внутри трансформа
 * канваса, поэтому рамка остаётся под курсором при любом зуме и панораме.
 */
export function SceneMarqueeRect({
  drag,
  grid,
}: {
  drag: { start: ScenePoint; current: ScenePoint };
  grid: SceneGrid;
}) {
  const rect = marqueeRect(drag.start, drag.current, grid);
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
}
