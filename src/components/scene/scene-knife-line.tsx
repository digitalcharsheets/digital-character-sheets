'use client';

import { SCENE_PALETTE, type ScenePoint } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE KNIFE LINE ───────────────────────────────────────────
 * Линия разреза поверх карты: от точки нажатия до текущего положения
 * указателя. Точки приходят сырыми (без снапа), а в координаты контейнера их
 * переводит `positionOf` — тот же расчёт вписывания/зума/панорамы, что и у
 * маркеров переходов, поэтому линия остаётся под курсором.
 */
export function SceneKnifeLine({
  drag,
  positionOf,
}: {
  drag: { start: ScenePoint; current: ScenePoint };
  positionOf: (point: ScenePoint) => { left: number; top: number };
}) {
  const start = positionOf(drag.start);
  const current = positionOf(drag.current);
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      aria-hidden
      data-testid="scene-knife-overlay"
    >
      <line
        data-testid="scene-knife-line"
        x1={start.left}
        y1={start.top}
        x2={current.left}
        y2={current.top}
        stroke={SCENE_PALETTE.turnRing}
        strokeWidth={2}
        strokeDasharray="7 5"
        strokeLinecap="round"
      />
      <circle
        cx={start.left}
        cy={start.top}
        r={4}
        fill={SCENE_PALETTE.turnRing}
      />
      <circle
        cx={current.left}
        cy={current.top}
        r={4}
        fill={SCENE_PALETTE.turnRing}
      />
    </svg>
  );
}
