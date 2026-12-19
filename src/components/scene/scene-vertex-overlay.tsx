'use client';

import {
  SCENE_PALETTE,
  type ScenePoint,
  type VertexHandle,
  type VertexHandleKind,
  type VertexHandleSet,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VERTEX OVERLAY ───────────────────────────────────────
 * Ручки вершин/якорей/контрольных точек/дуг поверх канваса в координатах
 * контейнера (как у маркеров переходов и контура): мировые точки приходят из
 * `describeVertexHandles` (`world` уже с `matrix`), `positionOf` переводит их
 * в экранные пиксели через вписывание и камеру.
 *
 * Указатель обрабатывает обёртка канваса (hit-test по мировым координатам,
 * как у ручек трансформации), поэтому слой и ручки — `pointer-events-none`:
 * клик по ручке не всплывает как клик по кнопке, а выбирает ручку и начинает
 * drag в канвасе. Кнопки при этом остаются в порядке Tab и доступны с
 * клавиатуры: фокус выбирает ручку, `aria-label`/`title` описывают вид и
 * номер, `aria-pressed` — выбранную. Клавиши (стрелки/Delete/Esc) обрабатывает
 * `useSceneVertexEdit`, а не кнопка.
 *
 * Цвета — из `SCENE_PALETTE` (контент карты, не токены темы): ручки читаются
 * и на тёмном камне, и на бумаге; выбранная ручка подсвечивается кольцом
 * активного хода. Направляющие `C` и дуг рисуются пунктиром.
 */

export interface SceneVertexOverlayProps {
  handles: VertexHandleSet;
  selectedHandleId: string | null;
  /** Подпись группы ручек (`aria-label` слоя). */
  ariaLabel: string;
  handleLabel: (handle: VertexHandle) => string;
  /** Фокус/Enter на ручке — выбрать её (клик мышью обрабатывает канвас). */
  onSelect: (handleId: string) => void;
  positionOf: (world: ScenePoint) => { left: number; top: number };
}

const GLYPH_SIZE = 16;
const GUIDE_STROKE = 1.5;
const GUIDE_DASH = '4 3';

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Пиктограмма ручки: форма различает вид, цвет — обычное/выбранное. */
function HandleGlyph({
  kind,
  selected,
}: {
  kind: VertexHandleKind;
  selected: boolean;
}) {
  const stroke = selected ? SCENE_PALETTE.mapBase : SCENE_PALETTE.markerLabel;
  const fill = selected ? SCENE_PALETTE.turnRing : SCENE_PALETTE.mapBase;
  const glyphStroke = { stroke, strokeWidth: 1.6 };
  let shape;
  if (kind === 'vertex') {
    shape = (
      <rect
        x={3}
        y={3}
        width={10}
        height={10}
        rx={1.5}
        {...glyphStroke}
        fill={fill}
      />
    );
  } else if (kind === 'anchor') {
    shape = <circle cx={8} cy={8} r={5} {...glyphStroke} fill={fill} />;
  } else if (kind === 'control') {
    shape = (
      <path
        d="M8 1.8 L14.2 8 L8 14.2 L1.8 8 Z"
        stroke={SCENE_PALETTE.mapBase}
        strokeWidth={1.4}
        fill={selected ? SCENE_PALETTE.turnRing : SCENE_PALETTE.markerLabel}
      />
    );
  } else if (kind === 'arc-center') {
    shape = (
      <>
        <circle cx={8} cy={8} r={5.5} {...glyphStroke} fill={fill} />
        <path
          d="M8 4.4 V11.6 M4.4 8 H11.6"
          stroke={stroke}
          strokeWidth={1.4}
          strokeLinecap="round"
        />
      </>
    );
  } else if (kind === 'arc-radius') {
    shape = (
      <circle
        cx={8}
        cy={8}
        r={4.4}
        stroke={SCENE_PALETTE.mapBase}
        strokeWidth={1.3}
        fill={selected ? SCENE_PALETTE.turnRing : SCENE_PALETTE.markerLabel}
      />
    );
  } else {
    // arc-start / arc-end: концы дуги — кольцо с точкой внутри.
    shape = (
      <>
        <circle cx={8} cy={8} r={5} {...glyphStroke} fill={fill} />
        <circle
          cx={8}
          cy={8}
          r={1.7}
          fill={selected ? SCENE_PALETTE.mapBase : SCENE_PALETTE.markerLabel}
        />
      </>
    );
  }
  return (
    <svg
      width={GLYPH_SIZE}
      height={GLYPH_SIZE}
      viewBox="0 0 16 16"
      aria-hidden
      className="block"
    >
      {shape}
    </svg>
  );
}

export function SceneVertexOverlay({
  handles,
  selectedHandleId,
  ariaLabel,
  handleLabel,
  onSelect,
  positionOf,
}: SceneVertexOverlayProps) {
  const guides = handles.handles.filter((handle) => handle.guide);
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid="scene-vertex-overlay"
      data-primitive-kind={handles.kind}
      className="pointer-events-none absolute inset-0 z-10"
    >
      {guides.length > 0 ? (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          aria-hidden
          data-testid="scene-vertex-guides"
        >
          {guides.map((handle) => {
            const guide = handle.guide!;
            const from = positionOf(guide.from);
            const to = positionOf(guide.to);
            const selected = handle.id === selectedHandleId;
            return (
              <line
                key={`guide-${handle.id}`}
                data-guide-id={handle.id}
                x1={round(from.left)}
                y1={round(from.top)}
                x2={round(to.left)}
                y2={round(to.top)}
                stroke={SCENE_PALETTE.markerLabel}
                strokeOpacity={selected ? 0.95 : 0.55}
                strokeWidth={selected ? GUIDE_STROKE + 0.6 : GUIDE_STROKE}
                strokeDasharray={GUIDE_DASH}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      ) : null}
      {handles.handles.map((handle) => {
        const point = positionOf(handle.world);
        const selected = handle.id === selectedHandleId;
        const label = handleLabel(handle);
        return (
          <button
            key={handle.id}
            type="button"
            data-testid="scene-vertex-handle"
            data-handle-id={handle.id}
            data-handle-kind={handle.kind}
            data-selected={selected ? 'true' : undefined}
            aria-label={label}
            aria-pressed={selected}
            title={label}
            className="focus-visible:ring-ring pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-transparent p-0 focus-visible:ring-2 focus-visible:outline-none"
            style={{ left: round(point.left), top: round(point.top) }}
            onFocus={() => onSelect(handle.id)}
            onClick={() => onSelect(handle.id)}
          >
            <HandleGlyph kind={handle.kind} selected={selected} />
          </button>
        );
      })}
    </div>
  );
}
