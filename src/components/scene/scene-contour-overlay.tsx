'use client';

import { SCENE_PALETTE, type ScenePoint } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CONTOUR OVERLAY ──────────────────────────────────────
 * Опорные точки и соединительные линии активного контура (полигон, линия,
 * кривая) поверх карты. Точки — в координатах контейнера (`positionOf`), как
 * у маркеров переходов: так они не плывут при вписывании и зуме, а превью
 * самой фигуры рисует `SceneSvg` по тем же клеткам.
 */
export function SceneContourOverlay({
  points,
  hoverPoint,
  positionOf,
  closed,
}: {
  points: readonly ScenePoint[];
  hoverPoint: ScenePoint | null;
  positionOf: (point: ScenePoint) => { left: number; top: number };
  /** Замкнутый контур: от последней точки к первой идёт замыкающая линия. */
  closed: boolean;
}) {
  if (points.length === 0) return null;
  const anchors = points.map(positionOf);
  const hover = hoverPoint ? positionOf(hoverPoint) : null;
  const linePoints = hover ? [...anchors, hover] : anchors;
  const polyline = linePoints
    .map((point) => `${point.left},${point.top}`)
    .join(' ');
  const first = anchors[0];
  const last = linePoints[linePoints.length - 1];
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      aria-hidden
      data-testid="scene-contour-overlay"
    >
      {linePoints.length >= 2 ? (
        <polyline
          data-testid="scene-contour-line"
          points={polyline}
          fill="none"
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={1.5}
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
      ) : null}
      {closed && linePoints.length >= 3 ? (
        <line
          data-testid="scene-contour-closing"
          x1={last.left}
          y1={last.top}
          x2={first.left}
          y2={first.top}
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={1.5}
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
      ) : null}
      {anchors.map((point, index) => (
        <circle
          key={index}
          data-testid="scene-contour-point"
          cx={point.left}
          cy={point.top}
          r={4}
          fill={SCENE_PALETTE.mapBase}
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={1.5}
        />
      ))}
      {hover ? (
        <circle
          data-testid="scene-contour-cursor"
          cx={hover.left}
          cy={hover.top}
          r={3}
          fill={SCENE_PALETTE.markerLabel}
        />
      ) : null}
    </svg>
  );
}
