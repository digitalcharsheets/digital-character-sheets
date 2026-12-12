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
 * Векторная карта без картинок: сетка, примитивы схемы v2 и токены из JSON.
 * Компонент чистый (без состояния и запросов), поэтому его же использует
 * редактор сцены; экран лишь передаёт отфильтрованные сервером токены.
 *
 * Геометрия отделена от роли: заливка/обводка выбирается по `role`, а фигура
 * может быть прямоугольником, эллипсом, полигоном или линией. Карта — контент:
 * цвета берутся из `SCENE_PALETTE`, а не из токенов темы, чтобы светлая тема
 * не превращала «тёмный камень» в белую доску.
 */

const CELL = SCENE_CELL_PX;

interface SceneSvgProps {
  scene: DisplaySceneView;
  /** Токен, чей сейчас ход: рисуется кольцом. */
  turnTokenId?: string | null;
  /** Выбранные в редакторе примитивы: показываются пунктирной рамкой. */
  selectedPrimitiveIds?: string[];
  /** Выбранные токены: рамка вокруг клетки токена. */
  selectedTokenIds?: string[];
  /** Углы масштаба выбранной фигуры (в клетках). */
  resizeHandles?: ScenePoint[];
  /** memberId → цвет профиля для PC-токенов в редакторе. */
  memberColors?: Record<string, string>;
  className?: string;
}

function toPoints(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x * CELL},${point.y * CELL}`).join(' ');
}

function tokenColor(
  token: DisplayTokenView,
  memberColors?: Record<string, string>,
): string {
  if (token.kind === 'pc') {
    return (
      token.color ??
      (token.memberId ? memberColors?.[token.memberId] : undefined) ??
      avatarColor(token.memberId ?? token.label)
    );
  }
  return token.kind === 'enemy' ? SCENE_PALETTE.enemy : SCENE_PALETTE.npc;
}

function tokenRadius(size: number): number {
  if (size >= 3) return CELL * 1.15;
  if (size === 2) return CELL * 0.8;
  return CELL * 0.4;
}

function PrimitiveLabel({ primitive }: { primitive: ScenePrimitive }) {
  if (primitive.kind === 'label') return null;
  if (!primitive.label) return null;
  const bounds = primitiveBounds(primitive);
  return (
    <text
      x={(bounds.x + bounds.w / 2) * CELL}
      y={(bounds.y + bounds.h / 2) * CELL}
      fontSize={CELL * 0.24}
      fontWeight={600}
      fill={SCENE_PALETTE.zoneLabel}
      textAnchor="middle"
      dominantBaseline="middle"
    >
      {primitive.label}
    </text>
  );
}

function ShapePrimitive({ primitive }: { primitive: ScenePrimitive }) {
  if (primitive.kind === 'label') {
    return (
      <text
        x={primitive.x * CELL}
        y={primitive.y * CELL}
        fontSize={CELL * 0.3 * (primitive.size ?? 1)}
        fontWeight={700}
        letterSpacing={CELL * 0.04 * (primitive.size ?? 1)}
        fill={SCENE_PALETTE.markerLabel}
        textAnchor="middle"
        dominantBaseline="middle"
        opacity={primitive.opacity}
      >
        {primitive.text}
      </text>
    );
  }

  const { role, opacity } = primitive;
  const dashedByRole = role === 'hazard' || role === 'door';
  const customDash = primitive.dash === true;
  const dashed = customDash || dashedByRole;
  const strokeOnly = role === 'wall' || role === 'door';
  const strokeColor =
    role === 'door'
      ? SCENE_PALETTE.doorEdge
      : role === 'hazard'
        ? SCENE_PALETTE.hazardEdge
        : role === 'wall'
          ? SCENE_PALETTE.wallEdge
          : role === 'water'
            ? SCENE_PALETTE.water
            : SCENE_PALETTE.floor;
  const fillColor =
    role === 'water'
      ? SCENE_PALETTE.water
      : role === 'hazard'
        ? SCENE_PALETTE.hazard
        : role === 'decor'
          ? SCENE_PALETTE.decor
          : SCENE_PALETTE.floor;
  const strokeWidth = CELL * (role === 'door' ? 0.2 : 0.24);
  const dashSpacing = primitive.dashSpacing ?? 2;
  const dashArray = customDash
    ? `${strokeWidth * dashSpacing} ${strokeWidth * dashSpacing}`
    : dashed
      ? `${CELL * 0.18} ${CELL * 0.14}`
      : undefined;

  const strokeProps = {
    fill: strokeOnly ? 'none' : fillColor,
    stroke: strokeOnly || dashed ? strokeColor : undefined,
    strokeWidth: strokeOnly || dashed ? strokeWidth : undefined,
    strokeDasharray: dashArray,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    opacity,
  };

  if (primitive.kind === 'rect') {
    return (
      <g>
        <rect
          x={primitive.x * CELL}
          y={primitive.y * CELL}
          width={primitive.w * CELL}
          height={primitive.h * CELL}
          {...strokeProps}
        />
        <PrimitiveLabel primitive={primitive} />
      </g>
    );
  }

  if (primitive.kind === 'ellipse') {
    return (
      <g>
        <ellipse
          cx={primitive.cx * CELL}
          cy={primitive.cy * CELL}
          rx={primitive.rx * CELL}
          ry={primitive.ry * CELL}
          {...strokeProps}
        />
        <PrimitiveLabel primitive={primitive} />
      </g>
    );
  }

  const points = toPoints(primitive.points);
  if (primitive.kind === 'polygon') {
    if (primitive.holes && primitive.holes.length > 0) {
      const path = [primitive.points, ...primitive.holes]
        .map((ring) => `M ${toPoints(ring).replaceAll(' ', ' L ')} Z`)
        .join(' ');
      return (
        <g>
          <path d={path} fillRule="evenodd" {...strokeProps} />
          <PrimitiveLabel primitive={primitive} />
        </g>
      );
    }
    return (
      <g>
        <polygon points={points} {...strokeProps} />
        <PrimitiveLabel primitive={primitive} />
      </g>
    );
  }

  return (
    <g>
      <polyline
        points={points}
        fill="none"
        stroke={strokeColor}
        strokeWidth={CELL * (primitive.width ?? (role === 'door' ? 0.2 : 0.24))}
        strokeDasharray={
          primitive.dash
            ? `${CELL * (primitive.width ?? (role === 'door' ? 0.2 : 0.24)) * (primitive.dashSpacing ?? 2)} ${CELL * (primitive.width ?? (role === 'door' ? 0.2 : 0.24)) * (primitive.dashSpacing ?? 2)}`
            : undefined
        }
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={opacity}
      />
      <PrimitiveLabel primitive={primitive} />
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
  const radius = tokenRadius(token.size);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  const color = tokenColor(token);
  const hp = hpFromVitals(token.vitals);
  // HP — кольцо вокруг кружка, а не полоска под ним: на карте полоса
  // перекрывала подпись и плохо читалась на ТВ, кольцо же видно со всех сторон.
  const ringRadius = radius + CELL * 0.12;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const hpStrokeWidth = CELL * 0.14;
  // Кольцо хода живёт между кружком токена и кольцом HP: снаружи его
  // перекрывал толстый HP-ободок, и подсветка «чей ход» пропадала ровно у
  // тех токенов, у которых есть здоровье.
  const turnRingRadius = radius + CELL * 0.06;
  const turnStrokeWidth = CELL * 0.07;
  const opacity = token.opacity ?? 1;

  return (
    <g data-token-id={token.id} data-token-kind={token.kind} opacity={opacity}>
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
        fontSize={Math.min(radius * 0.9, CELL * 0.8)}
        fontWeight={700}
        fill={SCENE_PALETTE.tokenText}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {tokenInitials(token.label)}
      </text>
      {hp ? (
        <g data-testid="token-hp-ring">
          <circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={SCENE_PALETTE.hpTrack}
            strokeWidth={hpStrokeWidth}
          />
          <circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={
              hpTone(hp) === 'low'
                ? SCENE_PALETTE.hpLow
                : hpTone(hp) === 'mid'
                  ? SCENE_PALETTE.hpMid
                  : SCENE_PALETTE.hpHigh
            }
            strokeWidth={hpStrokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${ringCircumference * hpRatio(hp)} ${ringCircumference}`}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        </g>
      ) : null}
      {active ? (
        <circle
          data-testid="token-turn-ring"
          cx={cx}
          cy={cy}
          r={turnRingRadius}
          fill="none"
          stroke={SCENE_PALETTE.turnRing}
          strokeWidth={turnStrokeWidth}
        />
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
  selectedPrimitiveIds,
  selectedTokenIds,
  resizeHandles,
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
        <g
          key={primitive.id}
          data-primitive-id={primitive.id}
          data-primitive-kind={primitive.kind}
        >
          <ShapePrimitive primitive={primitive} />
        </g>
      ))}
      {(selectedPrimitiveIds ?? []).map((selectedId) => {
        const selected = scene.primitives.find(
          (primitive) => primitive.id === selectedId,
        );
        if (!selected) return null;
        const bounds = primitiveBounds(selected);
        const pad = CELL * 0.12;
        return (
          <rect
            key={selectedId}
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
      })}
      {(resizeHandles ?? []).map((point, index) => (
        <rect
          key={`handle-${index}`}
          data-testid="scene-resize-handle"
          x={point.x * CELL - CELL * 0.11}
          y={point.y * CELL - CELL * 0.11}
          width={CELL * 0.22}
          height={CELL * 0.22}
          fill={SCENE_PALETTE.tokenLabelHalo}
          stroke={SCENE_PALETTE.markerLabel}
          strokeWidth={CELL * 0.05}
        />
      ))}
      {scene.tokens.map((token) => (
        <TokenGlyph
          key={token.id}
          token={token}
          active={token.id === turnTokenId}
        />
      ))}
      {(selectedTokenIds ?? []).map((tokenId) => {
        const token = scene.tokens.find((item) => item.id === tokenId);
        if (!token) return null;
        const pad = CELL * 0.12;
        return (
          <rect
            key={`token-selection-${tokenId}`}
            data-testid="token-selection"
            x={token.x * CELL - pad}
            y={token.y * CELL - pad}
            width={token.size * CELL + pad * 2}
            height={token.size * CELL + pad * 2}
            fill="none"
            stroke={SCENE_PALETTE.markerLabel}
            strokeWidth={CELL * 0.07}
            strokeDasharray={`${CELL * 0.16} ${CELL * 0.1}`}
            rx={CELL * 0.2}
          />
        );
      })}
    </svg>
  );
}
