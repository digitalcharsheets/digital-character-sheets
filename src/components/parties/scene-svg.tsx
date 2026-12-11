import { avatarColor } from '@/lib/avatar';
import {
  hpFromVitals,
  hpRatio,
  hpTone,
  tokenInitials,
} from '@/lib/display-view';
import { primitiveBounds } from '@/lib/parties/scene-edit';
import type { ScenePoint, ScenePrimitive } from '@/lib/parties/scene-types';
import type { DisplaySceneView, DisplayTokenView } from '@/lib/parties/types';
import { cn } from '@/lib/utils';

import { SCENE_CELL_PX, SCENE_PALETTE } from './scene-palette';

/**
 * ─── LANDMARK: SCENE SVG ──────────────────────────────────────────────────
 * Векторная карта без картинок: сетка, примитивы и токены рисуются из JSON.
 * Компонент чистый (без состояния и запросов), поэтому его же использует
 * редактор сцены; экран лишь передаёт отфильтрованные сервером токены.
 *
 * Карта — контент: цвета берутся из `SCENE_PALETTE`, а не из токенов темы,
 * чтобы светлая тема не превращала «тёмный камень» в белую доску. Подписи
 * токенов читаются на любом фоне за счёт обводки.
 */

const CELL = SCENE_CELL_PX;

interface SceneSvgProps {
  scene: DisplaySceneView;
  /** Токен, чей сейчас ход: рисуется кольцом. */
  turnTokenId?: string | null;
  /** Выбранный в редакторе примитив: показывается пунктирной рамкой. */
  selectedPrimitiveId?: string | null;
  className?: string;
}

function toPoints(points: ScenePoint[]): string {
  return points.map((point) => `${point.x * CELL},${point.y * CELL}`).join(' ');
}

function centroid(points: ScenePoint[]): ScenePoint {
  const sum = points.reduce(
    (acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }),
    { x: 0, y: 0 },
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function tokenColor(token: DisplayTokenView): string {
  if (token.kind === 'pc') {
    return avatarColor(token.memberId ?? token.label);
  }
  return token.kind === 'enemy' ? SCENE_PALETTE.enemy : SCENE_PALETTE.npc;
}

function ShapePrimitive({ primitive }: { primitive: ScenePrimitive }) {
  if (primitive.type === 'label') {
    return (
      <text
        x={primitive.x * CELL}
        y={primitive.y * CELL}
        fontSize={CELL * 0.3}
        fontWeight={700}
        letterSpacing={CELL * 0.04}
        fill={SCENE_PALETTE.markerLabel}
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {primitive.text}
      </text>
    );
  }

  const points = toPoints(primitive.points);
  const center = centroid(primitive.points);

  if (primitive.type === 'wall') {
    return (
      <g>
        <polyline
          points={points}
          fill="none"
          stroke={SCENE_PALETTE.wallEdge}
          strokeWidth={CELL * 0.32}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={points}
          fill="none"
          stroke={SCENE_PALETTE.wall}
          strokeWidth={CELL * 0.22}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {primitive.label ? (
          <text
            x={center.x * CELL}
            y={center.y * CELL}
            fontSize={CELL * 0.24}
            fontWeight={600}
            fill={SCENE_PALETTE.zoneLabel}
            textAnchor="middle"
          >
            {primitive.label}
          </text>
        ) : null}
      </g>
    );
  }

  if (primitive.type === 'door') {
    return (
      <polyline
        points={points}
        fill="none"
        stroke={SCENE_PALETTE.doorEdge}
        strokeWidth={CELL * 0.2}
        strokeDasharray={`${CELL * 0.22} ${CELL * 0.14}`}
        strokeLinecap="round"
      />
    );
  }

  if (primitive.type === 'hazard') {
    return (
      <g>
        <polygon
          points={points}
          fill={SCENE_PALETTE.hazard}
          fillOpacity={0.32}
          stroke={SCENE_PALETTE.hazardEdge}
          strokeWidth={CELL * 0.05}
          strokeDasharray={`${CELL * 0.18} ${CELL * 0.14}`}
        />
        {primitive.label ? (
          <text
            x={center.x * CELL}
            y={center.y * CELL}
            fontSize={CELL * 0.22}
            fontWeight={600}
            fill={SCENE_PALETTE.zoneLabel}
            textAnchor="middle"
          >
            {primitive.label}
          </text>
        ) : null}
      </g>
    );
  }

  const fill =
    primitive.type === 'water' ? SCENE_PALETTE.water : SCENE_PALETTE.floor;
  return (
    <g>
      <polygon points={points} fill={fill} fillOpacity={0.92} />
      {primitive.label ? (
        <text
          x={center.x * CELL}
          y={center.y * CELL}
          fontSize={CELL * 0.24}
          fontWeight={600}
          fill={SCENE_PALETTE.zoneLabel}
          textAnchor="middle"
        >
          {primitive.label}
        </text>
      ) : null}
    </g>
  );
}

function TokenGlyph({
  token,
  active,
}: {
  token: DisplayTokenView;
  active: boolean;
}) {
  const radius = CELL * (token.size === 2 ? 0.8 : 0.4);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  const color = tokenColor(token);
  const hp = hpFromVitals(token.vitals);
  const barWidth = radius * 1.7;
  const barHeight = CELL * 0.13;
  const barTop = cy + radius * 0.45;

  return (
    <g data-token-id={token.id} data-token-kind={token.kind}>
      {active ? (
        <circle
          cx={cx}
          cy={cy}
          r={radius + CELL * 0.1}
          fill="none"
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={CELL * 0.08}
        />
      ) : null}
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={color}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.04}
      />
      <text
        x={cx}
        y={cy}
        fontSize={radius * 0.9}
        fontWeight={700}
        fill={SCENE_PALETTE.tokenText}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {tokenInitials(token.label)}
      </text>
      {hp ? (
        <g>
          <rect
            x={cx - barWidth / 2}
            y={barTop}
            width={barWidth}
            height={barHeight}
            rx={barHeight / 2}
            fill={SCENE_PALETTE.hpTrack}
          />
          <rect
            x={cx - barWidth / 2}
            y={barTop}
            width={barWidth * hpRatio(hp)}
            height={barHeight}
            rx={barHeight / 2}
            fill={
              hpTone(hp) === 'low'
                ? SCENE_PALETTE.hpLow
                : hpTone(hp) === 'mid'
                  ? SCENE_PALETTE.hpMid
                  : SCENE_PALETTE.hpHigh
            }
          />
        </g>
      ) : null}
      <text
        x={cx}
        y={cy + radius + CELL * 0.3}
        fontSize={CELL * 0.26}
        fontWeight={600}
        fill={SCENE_PALETTE.tokenLabel}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.06}
        paintOrder="stroke"
        textAnchor="middle"
      >
        {token.label}
      </text>
    </g>
  );
}

export function SceneSvg({
  scene,
  turnTokenId,
  selectedPrimitiveId,
  className,
}: SceneSvgProps) {
  const width = scene.grid.cols * CELL;
  const height = scene.grid.rows * CELL;
  const gridId = `scene-grid-${scene.id}`;
  const isPaper = scene.background === 'paper';
  const baseFill =
    scene.background === 'none'
      ? 'transparent'
      : isPaper
        ? SCENE_PALETTE.paperBase
        : SCENE_PALETTE.mapBase;
  const gridColor = isPaper ? SCENE_PALETTE.gridOnPaper : SCENE_PALETTE.grid;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="display-scene"
      // Текст карты — контент, а не поле ввода: выделение мышью мешало
      // перетаскиванию токенов. Указатель обрабатывает обёртка канваса.
      className={cn(
        'pointer-events-none block h-full w-full select-none',
        className,
      )}
    >
      <defs>
        <pattern
          id={gridId}
          width={CELL}
          height={CELL}
          patternUnits="userSpaceOnUse"
        >
          <path
            d={`M ${CELL} 0 H 0 V ${CELL}`}
            fill="none"
            stroke={gridColor}
            strokeOpacity={isPaper ? 0.14 : 0.06}
            strokeWidth={1}
          />
        </pattern>
      </defs>
      <rect width={width} height={height} fill={baseFill} />
      <rect width={width} height={height} fill={`url(#${gridId})`} />
      {scene.primitives.map((primitive) => (
        <g key={primitive.id} data-primitive-id={primitive.id}>
          <ShapePrimitive primitive={primitive} />
        </g>
      ))}
      {(() => {
        if (!selectedPrimitiveId) return null;
        const selected = scene.primitives.find(
          (primitive) => primitive.id === selectedPrimitiveId,
        );
        if (!selected) return null;
        const bounds = primitiveBounds(selected);
        const pad = CELL * 0.12;
        return (
          <rect
            data-testid="primitive-selection"
            x={bounds.x * CELL - pad}
            y={bounds.y * CELL - pad}
            width={Math.max(CELL * 0.2, bounds.w * CELL + pad * 2)}
            height={Math.max(CELL * 0.2, bounds.h * CELL + pad * 2)}
            fill="none"
            stroke={SCENE_PALETTE.markerLabel}
            strokeWidth={CELL * 0.07}
            strokeDasharray={`${CELL * 0.16} ${CELL * 0.1}`}
          />
        );
      })()}
      {scene.tokens.map((token) => (
        <TokenGlyph
          key={token.id}
          token={token}
          active={token.id === turnTokenId}
        />
      ))}
    </svg>
  );
}
