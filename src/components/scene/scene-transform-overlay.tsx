import {
  SCENE_CELL_PX,
  SCENE_PALETTE,
  type ResizeCorner,
  type ScenePoint,
  type TransformFrame,
} from '@/lib/scene';

import { resizeHandleList, TRANSFORM_CORNERS } from './scene-canvas-handles';

/**
 * ─── LANDMARK: SCENE TRANSFORM OVERLAY ────────────────────────────────────
 * Рамка и ручки выделенной цели трансформации внутри SVG канваса: у
 * одиночной фигуры рамка ориентирована по её матрице (образ локального
 * bbox), у группы — мировой AABB. Ручки те же, что у прежней рамки: четыре
 * квадрата в углах и круглая ручка поворота над верхней стороной.
 *
 * Разметка только для чтения: указатель обрабатывает обёртка канваса, а SVG
 * не перехватывает события (`pointer-events-none`). Цвета — из палитры карты,
 * а не из токенов темы: карта не следует теме.
 */

export interface SceneTransformOverlaySpec {
  frame: TransformFrame;
  /** id цели: для них `primitive-selection` не рисуется (рамка заменяет её). */
  ids: string[];
  /** Подпись ручки поворота из i18n; оверлей не тянет контекст перевода. */
  rotateLabel?: string;
  /** Дельта поворота в градусах во время жеста; без неё индикатора нет. */
  angle?: number;
}

interface SceneTransformOverlayProps {
  frame: TransformFrame;
  rotateLabel?: string;
  angle?: number;
}

const CELL = SCENE_CELL_PX;
const FRAME_STROKE = CELL * 0.07;
const FRAME_DASH = `${CELL * 0.16} ${CELL * 0.1}`;
const HANDLE_SIZE = CELL * 0.22;
const HANDLE_HALF = HANDLE_SIZE / 2;
const HANDLE_STROKE = CELL * 0.05;
const ROTATE_RADIUS = CELL * 0.15;
const ANGLE_FONT = CELL * 0.24;
const ANGLE_HEIGHT = CELL * 0.42;

function toPixels(point: ScenePoint): ScenePoint {
  return { x: point.x * CELL, y: point.y * CELL };
}

function midpoint(left: ScenePoint, right: ScenePoint): ScenePoint {
  return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Значок поворота внутри круглой ручки: дуга по часовой стрелке со
 * стрелкой на конце. Рисуется в пикселях viewBox, поэтому не зависит от
 * масштаба карты.
 */
function rotateGlyphPath(cx: number, cy: number): string {
  const radius = ROTATE_RADIUS * 0.55;
  const startAngle = (210 * Math.PI) / 180;
  const endAngle = (510 * Math.PI) / 180;
  const start = {
    x: cx + radius * Math.cos(startAngle),
    y: cy + radius * Math.sin(startAngle),
  };
  const end = {
    x: cx + radius * Math.cos(endAngle),
    y: cy + radius * Math.sin(endAngle),
  };
  // Касательная в конце дуги (по возрастанию угла) и нормаль к ней — крылья
  // стрелки; так наконечник смотрит по ходу вращения при любом центре.
  const tangent = {
    x: -Math.sin(endAngle),
    y: Math.cos(endAngle),
  };
  const normal = { x: -tangent.y, y: tangent.x };
  const wing = (sign: number) => ({
    x: end.x - tangent.x * radius * 0.9 + normal.x * radius * 0.55 * sign,
    y: end.y - tangent.y * radius * 0.9 + normal.y * radius * 0.55 * sign,
  });
  const first = wing(1);
  const second = wing(-1);
  return [
    `M ${round(start.x)} ${round(start.y)}`,
    `A ${round(radius)} ${round(radius)} 0 1 1 ${round(end.x)} ${round(end.y)}`,
    `M ${round(first.x)} ${round(first.y)}`,
    `L ${round(end.x)} ${round(end.y)}`,
    `L ${round(second.x)} ${round(second.y)}`,
  ].join(' ');
}

/** Текст индикатора: целые градусы, `-0` превращается в `0`. */
function angleLabel(angle: number): string {
  const rounded = Math.round(angle);
  return `${Object.is(rounded, -0) ? 0 : rounded}°`;
}

/** Ширина плашки угла: по числу знаков, чтобы `-120°` не вылезал за рамку. */
function angleBadgeWidth(text: string): number {
  return Math.max(CELL * 0.72, CELL * (0.22 * [...text].length + 0.28));
}

export function SceneTransformOverlay({
  frame,
  rotateLabel,
  angle,
}: SceneTransformOverlayProps) {
  const corners: Record<ResizeCorner, ScenePoint> = {
    nw: toPixels(frame.corners.nw),
    ne: toPixels(frame.corners.ne),
    se: toPixels(frame.corners.se),
    sw: toPixels(frame.corners.sw),
  };
  const framePoints = TRANSFORM_CORNERS.map(
    (corner) => `${round(corners[corner].x)},${round(corners[corner].y)}`,
  ).join(' ');
  const topMiddle = midpoint(corners.nw, corners.ne);
  const rotatePoint = toPixels(frame.rotateHandle);
  const center = toPixels(frame.center);
  const badge = angle === undefined ? null : angleLabel(angle);
  const badgeWidth = badge === null ? 0 : angleBadgeWidth(badge);

  return (
    <g
      data-testid="scene-transform-overlay"
      data-frame-kind={frame.kind}
      pointerEvents="none"
    >
      <polygon
        data-testid="scene-transform-frame"
        points={framePoints}
        fill="none"
        stroke={SCENE_PALETTE.markerLabel}
        strokeWidth={FRAME_STROKE}
        strokeDasharray={FRAME_DASH}
        strokeLinejoin="round"
      />
      <line
        data-testid="scene-rotate-stem"
        x1={round(topMiddle.x)}
        y1={round(topMiddle.y)}
        x2={round(rotatePoint.x)}
        y2={round(rotatePoint.y)}
        stroke={SCENE_PALETTE.markerLabel}
        strokeWidth={HANDLE_STROKE}
      />
      {resizeHandleList(frame).map(({ corner, point }) => {
        const handle = toPixels(point);
        return (
          <rect
            key={corner}
            data-testid="scene-resize-handle"
            data-corner={corner}
            x={round(handle.x - HANDLE_HALF)}
            y={round(handle.y - HANDLE_HALF)}
            width={HANDLE_SIZE}
            height={HANDLE_SIZE}
            fill={SCENE_PALETTE.tokenLabelHalo}
            stroke={SCENE_PALETTE.markerLabel}
            strokeWidth={HANDLE_STROKE}
          />
        );
      })}
      <g data-testid="scene-rotate-handle" role="img" aria-label={rotateLabel}>
        {rotateLabel === undefined ? null : <title>{rotateLabel}</title>}
        <circle
          cx={round(rotatePoint.x)}
          cy={round(rotatePoint.y)}
          r={ROTATE_RADIUS}
          fill={SCENE_PALETTE.tokenLabelHalo}
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={HANDLE_STROKE}
        />
        <path
          d={rotateGlyphPath(rotatePoint.x, rotatePoint.y)}
          fill="none"
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={CELL * 0.045}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      {badge === null ? null : (
        <g
          data-testid="scene-transform-angle"
          transform={`translate(${round(center.x)}, ${round(center.y)})`}
        >
          <rect
            x={-badgeWidth / 2}
            y={-ANGLE_HEIGHT / 2}
            width={badgeWidth}
            height={ANGLE_HEIGHT}
            rx={CELL * 0.1}
            fill={SCENE_PALETTE.tokenLabelHalo}
            fillOpacity={0.92}
            stroke={SCENE_PALETTE.markerLabel}
            strokeWidth={CELL * 0.04}
          />
          <text
            x={0}
            y={0}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={ANGLE_FONT}
            fontWeight={700}
            fill={SCENE_PALETTE.markerLabel}
          >
            {badge}
          </text>
        </g>
      )}
    </g>
  );
}
