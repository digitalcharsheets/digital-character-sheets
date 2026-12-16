import { memo, useId } from 'react';

import {
  estimateLabelWidth,
  primitiveBounds,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  SKEW_MATRIX,
  skewViewBox,
  surfaceStyle,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneRenderToken,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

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
  scene: SceneRenderModel;
  /** Токен, чей сейчас ход: рисуется кольцом. */
  turnTokenId?: string | null;
  /** Выбранные в редакторе примитивы: показываются пунктирной рамкой. */
  selectedPrimitiveIds?: string[];
  /** Выбранные токены: рамка вокруг клетки токена. */
  selectedTokenIds?: string[];
  /** Углы масштаба выбранной фигуры (в клетках). */
  resizeHandles?: ScenePoint[];
  /**
   * `skew` — третье ТВ-представление: та же плоская карта под матрицей 30°,
   * без экструзии стен и стендиков (DIORAMA §5.0, вариант B). Редактор и
   * галерея используют плоский вид по умолчанию.
   */
  view?: 'flat' | 'skew';
  className?: string;
}

function toPoints(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x * CELL},${point.y * CELL}`).join(' ');
}

function tokenRadius(size: number): number {
  if (size >= 3) return CELL * 1.15;
  if (size === 2) return CELL * 0.8;
  return CELL * 0.4;
}

const LABEL_EDGE_PAD = CELL * 0.08;
const ZONE_LABEL_FONT = CELL * 0.24;
const TOKEN_LABEL_FONT = CELL * 0.26;

/**
 * Прижимает центр подписи по X внутрь карты: длинное имя у левого/правого
 * края иначе обрезается viewBox'ом. Если текст шире самой карты, центрируем
 * его — уменьшать кегль или резать имя рендер не вправе; 80-символьные имена
 * на крошечной сетке остаются известным пределом (см. отчёт/роадмап).
 */
function fitLabelCenterX(
  centerX: number,
  frameWidth: number,
  text: string,
  fontSize: number,
  letterSpacing = 0,
): number {
  const halfWidth =
    estimateLabelWidth(text, fontSize, letterSpacing) / 2 + LABEL_EDGE_PAD;
  if (halfWidth * 2 >= frameWidth) return frameWidth / 2;
  return Math.min(Math.max(centerX, halfWidth), frameWidth - halfWidth);
}

/** То же по Y для подписей с `dominantBaseline="middle"`. */
function fitLabelCenterY(
  centerY: number,
  frameHeight: number,
  fontSize: number,
): number {
  const halfHeight = fontSize * 0.6 + LABEL_EDGE_PAD;
  if (halfHeight * 2 >= frameHeight) return frameHeight / 2;
  return Math.min(Math.max(centerY, halfHeight), frameHeight - halfHeight);
}

/**
 * Базовая линия подписи токена: по умолчанию под кружком, но у нижнего края
 * карты она уходила за viewBox — там подпись переносится над токеном.
 */
function tokenLabelY(
  centerY: number,
  radius: number,
  frameHeight: number,
  fontSize: number,
): number {
  const below = centerY + radius + CELL * 0.3;
  const descender = fontSize * 0.24 + LABEL_EDGE_PAD;
  if (below + descender <= frameHeight) return below;
  const above = centerY - radius - fontSize * 0.24 - CELL * 0.1;
  if (above - fontSize * 0.8 >= LABEL_EDGE_PAD) return above;
  return Math.min(
    Math.max(below, fontSize * 0.8 + LABEL_EDGE_PAD),
    frameHeight - descender,
  );
}

function PrimitiveLabel({
  primitive,
  frameWidth,
  frameHeight,
}: {
  primitive: ScenePrimitive;
  frameWidth: number;
  frameHeight: number;
}) {
  if (primitive.kind === 'label') return null;
  if (!primitive.label) return null;
  const bounds = primitiveBounds(primitive);
  const x = fitLabelCenterX(
    (bounds.x + bounds.w / 2) * CELL,
    frameWidth,
    primitive.label,
    ZONE_LABEL_FONT,
  );
  const y = fitLabelCenterY(
    (bounds.y + bounds.h / 2) * CELL,
    frameHeight,
    ZONE_LABEL_FONT,
  );
  return (
    <text
      x={x}
      y={y}
      fontSize={ZONE_LABEL_FONT}
      fontWeight={600}
      fill={SCENE_PALETTE.zoneLabel}
      textAnchor="middle"
      dominantBaseline="middle"
    >
      {primitive.label}
    </text>
  );
}

function ShapePrimitive({
  primitive,
  frameWidth,
  frameHeight,
}: {
  primitive: ScenePrimitive;
  frameWidth: number;
  frameHeight: number;
}) {
  if (primitive.kind === 'label') {
    const fontSize = CELL * 0.3 * (primitive.size ?? 1);
    const letterSpacing = CELL * 0.04 * (primitive.size ?? 1);
    return (
      <text
        x={fitLabelCenterX(
          primitive.x * CELL,
          frameWidth,
          primitive.text,
          fontSize,
          letterSpacing,
        )}
        y={fitLabelCenterY(primitive.y * CELL, frameHeight, fontSize)}
        fontSize={fontSize}
        fontWeight={700}
        letterSpacing={letterSpacing}
        fill={SCENE_PALETTE.markerLabel}
        textAnchor="middle"
        dominantBaseline="middle"
        opacity={primitive.opacity}
      >
        {primitive.text}
      </text>
    );
  }

  // Стиль роли — из общего модуля: flat и диорама не расходятся в пунктире
  // и цветах (door/hazard пунктирны везде, decor обводится своим цветом).
  const style = surfaceStyle(primitive);
  const paint = {
    fill: style.fill,
    ...(style.stroke === undefined ? {} : { stroke: style.stroke }),
    ...(style.strokeWidth === undefined
      ? {}
      : { strokeWidth: style.strokeWidth }),
    ...(style.dashArray === undefined
      ? {}
      : { strokeDasharray: style.dashArray }),
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    opacity: primitive.opacity,
  };

  if (primitive.kind === 'rect') {
    return (
      <g>
        <rect
          x={primitive.x * CELL}
          y={primitive.y * CELL}
          width={primitive.w * CELL}
          height={primitive.h * CELL}
          {...paint}
        />
        <PrimitiveLabel
          primitive={primitive}
          frameWidth={frameWidth}
          frameHeight={frameHeight}
        />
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
          {...paint}
        />
        <PrimitiveLabel
          primitive={primitive}
          frameWidth={frameWidth}
          frameHeight={frameHeight}
        />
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
          <path d={path} fillRule="evenodd" {...paint} />
          <PrimitiveLabel
            primitive={primitive}
            frameWidth={frameWidth}
            frameHeight={frameHeight}
          />
        </g>
      );
    }
    return (
      <g>
        <polygon points={points} {...paint} />
        <PrimitiveLabel
          primitive={primitive}
          frameWidth={frameWidth}
          frameHeight={frameHeight}
        />
      </g>
    );
  }

  return (
    <g>
      <polyline points={points} {...paint} />
      <PrimitiveLabel
        primitive={primitive}
        frameWidth={frameWidth}
        frameHeight={frameHeight}
      />
    </g>
  );
}

function TokenGlyph({
  token,
  active,
  frameWidth,
  frameHeight,
}: {
  token: SceneRenderToken;
  active: boolean;
  frameWidth: number;
  frameHeight: number;
}) {
  const radius = tokenRadius(token.size);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  // Подпись не должна обрезаться краем карты: по X центр прижимается к
  // границам по оценённой ширине, по Y у нижнего ряда переезжает над токеном.
  const labelX = fitLabelCenterX(cx, frameWidth, token.label, TOKEN_LABEL_FONT);
  const labelY = tokenLabelY(cy, radius, frameHeight, TOKEN_LABEL_FONT);
  const { color, initials } = token.presentation;
  // Кольцо HP — только при открытом `showHp`: payload с виталиями без флага
  // не должен раскрывать здоровье через рендер (DioramaSvg проверяет так же).
  const hp = token.showHp ? token.presentation.hp : undefined;
  const hpRatio =
    hp && Number.isFinite(hp.ratio) ? Math.max(0, Math.min(1, hp.ratio)) : 0;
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
  // Скрытый токен видит только мастер (редактор, GM-превью, GM-RUN): на ТВ и
  // у игрока таких токенов нет в allowlist-виде. Маркер — пунктирное кольцо
  // снаружи HP/хода и слэш поверх кружка; подложка держит его читаемым и на
  // камне, и на бумаге. HP, кольцо хода и рамка выделения остаются на месте.
  const hidden = token.visible === false;
  const hiddenRingRadius = radius + CELL * 0.26;
  const slash = radius * 0.72;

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
        {initials}
      </text>
      {hp ? (
        <g data-testid="token-hp-ring">
          <circle
            data-testid="token-hp-track"
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={SCENE_PALETTE.hpTrack}
            strokeWidth={hpStrokeWidth}
          />
          {/* Нулевая доля — только трек: dasharray «0 …» с round-окончанием
              рисует точку и создаёт ложное «немного HP» на нуле. */}
          {hpRatio > 0 ? (
            <circle
              data-testid="token-hp-arc"
              cx={cx}
              cy={cy}
              r={ringRadius}
              fill="none"
              stroke={
                hp.tone === 'low'
                  ? SCENE_PALETTE.hpLow
                  : hp.tone === 'mid'
                    ? SCENE_PALETTE.hpMid
                    : SCENE_PALETTE.hpHigh
              }
              strokeWidth={hpStrokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${ringCircumference * hpRatio} ${ringCircumference}`}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          ) : null}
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
      {hidden ? (
        <g data-testid="token-hidden-marker">
          <circle
            cx={cx}
            cy={cy}
            r={hiddenRingRadius}
            fill="none"
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeWidth={CELL * 0.12}
            strokeOpacity={0.8}
          />
          <circle
            cx={cx}
            cy={cy}
            r={hiddenRingRadius}
            fill="none"
            stroke={SCENE_PALETTE.hiddenMarker}
            strokeWidth={CELL * 0.065}
            strokeDasharray={`${CELL * 0.13} ${CELL * 0.1}`}
          />
          <line
            x1={cx - slash}
            y1={cy - slash}
            x2={cx + slash}
            y2={cy + slash}
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeWidth={CELL * 0.16}
            strokeLinecap="round"
          />
          <line
            x1={cx - slash}
            y1={cy - slash}
            x2={cx + slash}
            y2={cy + slash}
            stroke={SCENE_PALETTE.hiddenMarker}
            strokeWidth={CELL * 0.085}
            strokeLinecap="round"
          />
        </g>
      ) : null}
      <text
        data-testid="token-label"
        x={labelX}
        y={labelY}
        fontSize={TOKEN_LABEL_FONT}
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

function SceneSvgComponent({
  scene,
  turnTokenId,
  selectedPrimitiveIds,
  selectedTokenIds,
  resizeHandles,
  view = 'flat',
  className,
}: SceneSvgProps) {
  const width = scene.grid.cols * CELL;
  const height = scene.grid.rows * CELL;
  const isSkew = view === 'skew';
  // id паттерна сетки уникален для каждого экземпляра: одну сцену могут
  // рисовать одновременно канвас и превью/вьюер, а дубли id в DOM ломают
  // ссылку url(#…) и валидность разметки. scene.id оставляем для отладки.
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/gu, '');
  const sceneKey = scene.id.replace(/[^a-zA-Z0-9_-]/gu, '');
  const gridId = `scene-grid-${sceneKey}-${instanceId}`;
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
      viewBox={
        isSkew
          ? skewViewBox(width, height, CELL * 0.7)
          : `0 0 ${width} ${height}`
      }
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="display-scene"
      data-view={view}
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
      <g transform={isSkew ? SKEW_MATRIX : undefined}>
        <rect width={width} height={height} fill={baseFill} />
        <rect width={width} height={height} fill={`url(#${gridId})`} />
        {scene.primitives.map((primitive) => (
          <g
            key={primitive.id}
            data-primitive-id={primitive.id}
            data-primitive-kind={primitive.kind}
          >
            <ShapePrimitive
              primitive={primitive}
              frameWidth={width}
              frameHeight={height}
            />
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
            frameWidth={width}
            frameHeight={height}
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
      </g>
    </svg>
  );
}

/**
 * Мемоизация: на ТВ 304-опрос каждые 2,5 с меняет только пульс «В эфире», а
 * модель сцены и вид стабильны. Без `memo` плоская карта и скос пересобирали
 * бы весь SVG плотной сцены на каждом пульсе. В редакторе пропсы меняются
 * вместе с выделением/сценой, поэтому memo не мешает перерисовке.
 */
export const SceneSvg = memo(SceneSvgComponent);
SceneSvg.displayName = 'SceneSvg';
