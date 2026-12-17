import { memo } from 'react';

import {
  DIORAMA_CELL_PX,
  dioramaGridPath,
  dioramaHpArcPath,
  dioramaLabels,
  dioramaObjects,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  SCENE_PALETTE,
  surfaceStyle,
  type DioramaObject,
  type DioramaPoint,
  type DioramaTokenObject,
  type DioramaWallFaceKind,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneShapePrimitive,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: DIORAMA SVG ────────────────────────────────────────────────
 * ТВ-диорама: изометрия пола/сетки/воды/зон, экструдированные стены всех
 * wall-форм, токены-стендики с HP/ход-кольцами и подписи поверх геометрии.
 * Компонент чистый и получает только `SceneRenderModel` из allowlist-вида
 * (скрытые токены отфильтрованы сервером и дополнительно не рисуются).
 * `SceneSvg` редактора и галереи остаётся нетронутым; карта — контент, цвета
 * из `SCENE_PALETTE`.
 */

const CELL = DIORAMA_CELL_PX;
const HP_COLORS = {
  high: SCENE_PALETTE.hpHigh,
  mid: SCENE_PALETTE.hpMid,
  low: SCENE_PALETTE.hpLow,
} as const;

interface DioramaSvgProps {
  scene: SceneRenderModel;
  /** Токен, чей сейчас ход: золотое кольцо на базе. */
  turnTokenId?: string | null;
  className?: string;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pointString(points: DioramaPoint[]): string {
  return points.map((point) => `${round(point.x)},${round(point.y)}`).join(' ');
}

function pathString(points: DioramaPoint[], close: boolean): string {
  const commands = points.map(
    (point, index) =>
      `${index === 0 ? 'M' : 'L'} ${round(point.x)} ${round(point.y)}`,
  );
  return `${commands.join(' ')}${close ? ' Z' : ''}`;
}

/**
 * Затемнение цвета базы/контура. Цвет приходит из presentation и в теории
 * может быть коротким hex (`#fa0`) или не-hex строкой: без нормализации
 * `parseInt` давал NaN и в fill попадал `#fa00NaN`. Для не-hex возвращаем
 * исходную строку — браузер отрисует её как есть, без битого атрибута.
 */
function shadeHex(hex: string, factor: number): string {
  const raw = hex.trim().replace(/^#/u, '');
  const expanded = /^[0-9a-f]{3}$/iu.test(raw)
    ? raw
        .split('')
        .map((char) => char + char)
        .join('')
    : raw;
  if (!/^[0-9a-f]{6}$/iu.test(expanded)) return hex;
  const rgb = [0, 2, 4].map((offset) =>
    Math.max(
      0,
      Math.min(
        255,
        Math.round(parseInt(expanded.slice(offset, offset + 2), 16) * factor),
      ),
    ),
  );
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function wallFaceFill(kind: DioramaWallFaceKind): string {
  if (kind === 'top') return SCENE_PALETTE.wallEdge;
  return shadeHex(SCENE_PALETTE.wallEdge, kind === 'side-x' ? 0.56 : 0.7);
}

function isGroundPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  // `label` — верхний слой; любая wall-фигура — экструзия в objects.
  return primitive.kind !== 'label' && primitive.role !== 'wall';
}

function GroundPrimitive({ primitive }: { primitive: SceneShapePrimitive }) {
  // Те же правила ролей, что у плоской карты (`surfaceStyle`): door/hazard
  // пунктирны, decor обводится своим цветом. Wall сюда не попадает: все
  // wall-фигуры экструдируются, поэтому их dash не рисуется.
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
  const points = dioramaPrimitivePoints(primitive);

  let shape: React.ReactNode;
  if (primitive.kind === 'polyline') {
    shape = <polyline points={pointString(points)} {...paint} />;
  } else if (primitive.kind === 'polygon' && primitive.holes?.length) {
    const d = [
      pathString(points, true),
      ...primitive.holes.map((hole) =>
        pathString(
          hole.map((point) => isoProject(point.x, point.y)),
          true,
        ),
      ),
    ].join(' ');
    shape = <path d={d} fillRule="evenodd" {...paint} />;
  } else {
    shape = <polygon points={pointString(points)} {...paint} />;
  }

  return (
    <g
      data-primitive-id={primitive.id}
      data-primitive-kind={primitive.kind}
      data-primitive-role={primitive.role}
    >
      {shape}
    </g>
  );
}

function WallObject({ wall }: { wall: DioramaWallObject }) {
  return (
    <g
      data-testid="diorama-wall"
      data-wall-id={wall.id}
      data-object-kind="wall"
      opacity={wall.opacity}
    >
      {wall.faces.map((face, index) => (
        <polygon
          key={`${wall.id}-${face.kind}-${index}`}
          data-wall-face={face.kind}
          points={pointString(face.points)}
          fill={wallFaceFill(face.kind)}
        />
      ))}
    </g>
  );
}

function TokenStandee({
  object,
  active,
}: {
  object: DioramaTokenObject;
  active: boolean;
}) {
  const { token, geometry } = object;
  const { base, hp, turn, card, initials } = geometry;
  const hpValue = token.presentation.hp;
  const hit = Boolean(token.showHp && hpValue);
  const ratio = hit ? Math.max(0, Math.min(1, hpValue!.ratio)) : 0;

  return (
    <g
      data-testid="diorama-token"
      data-token-id={token.id}
      data-token-kind={token.kind}
      data-token-active={active ? 'true' : 'false'}
      opacity={token.opacity ?? 1}
    >
      <ellipse
        data-testid="diorama-token-base"
        cx={round(base.cx)}
        cy={round(base.cy)}
        rx={round(base.rx)}
        ry={round(base.ry)}
        fill={shadeHex(token.presentation.color, 0.62)}
        stroke={shadeHex(token.presentation.color, 0.42)}
        strokeWidth={round(base.strokeWidth)}
      />
      {hit ? (
        <g data-testid="diorama-token-hp-ring">
          {/* Трек виден на тёмной базе/карте; прогресс — явная дуга от
              верхней точки по часовой стрелке, а не pathLength у эллипса. */}
          <ellipse
            data-testid="diorama-token-hp-track"
            cx={round(hp.cx)}
            cy={round(hp.cy)}
            rx={round(hp.rx)}
            ry={round(hp.ry)}
            fill="none"
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeOpacity={0.78}
            strokeWidth={round(hp.strokeWidth)}
          />
          {ratio >= 0.999 ? (
            <ellipse
              data-testid="diorama-token-hp-arc"
              cx={round(hp.cx)}
              cy={round(hp.cy)}
              rx={round(hp.rx)}
              ry={round(hp.ry)}
              fill="none"
              stroke={HP_COLORS[hpValue!.tone]}
              strokeWidth={round(hp.strokeWidth)}
            />
          ) : ratio > 0 ? (
            <path
              data-testid="diorama-token-hp-arc"
              d={dioramaHpArcPath(hp, ratio)}
              fill="none"
              stroke={HP_COLORS[hpValue!.tone]}
              strokeWidth={round(hp.strokeWidth)}
              strokeLinecap="round"
            />
          ) : null}
        </g>
      ) : null}
      {active ? (
        <ellipse
          data-testid="diorama-token-turn-ring"
          cx={round(turn.cx)}
          cy={round(turn.cy)}
          rx={round(turn.rx)}
          ry={round(turn.ry)}
          fill="none"
          stroke={SCENE_PALETTE.turnRing}
          strokeWidth={round(turn.strokeWidth)}
        />
      ) : null}
      <rect
        data-testid="diorama-token-card"
        x={round(card.x)}
        y={round(card.y)}
        width={round(card.width)}
        height={round(card.height)}
        rx={round(card.radius)}
        fill={token.presentation.color}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={round(CELL * 0.04)}
      />
      <text
        x={round(initials.x)}
        y={round(initials.y)}
        fontSize={round(initials.fontSize)}
        fontWeight={700}
        fill={SCENE_PALETTE.tokenText}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {token.presentation.initials}
      </text>
    </g>
  );
}

function SceneObject({
  object,
  turnTokenId,
}: {
  object: DioramaObject;
  turnTokenId: string | null | undefined;
}) {
  if (object.kind === 'wall') return <WallObject wall={object} />;
  return (
    <TokenStandee
      object={object}
      active={Boolean(turnTokenId && object.id === turnTokenId)}
    />
  );
}

function DioramaSvgComponent({
  scene,
  turnTokenId,
  className,
}: DioramaSvgProps) {
  const isPaper = scene.background === 'paper';
  const baseFill =
    scene.background === 'none'
      ? 'transparent'
      : isPaper
        ? SCENE_PALETTE.paperBase
        : SCENE_PALETTE.mapBase;
  const gridColor = isPaper ? SCENE_PALETTE.gridOnPaper : SCENE_PALETTE.grid;
  const labels = dioramaLabels(scene);
  const objects = dioramaObjects(scene);
  const tokenLabels = objects.filter(
    (object): object is DioramaTokenObject => object.kind === 'token',
  );
  const mapCorners = [
    isoProject(0, 0),
    isoProject(scene.grid.cols, 0),
    isoProject(scene.grid.cols, scene.grid.rows),
    isoProject(0, scene.grid.rows),
  ];

  return (
    <svg
      viewBox={dioramaViewBox(scene)}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="diorama-svg"
      data-view="diorama"
      data-scene-id={scene.id}
      className={cn(
        'pointer-events-none block h-full w-full select-none',
        className,
      )}
    >
      <g data-layer="base">
        <polygon
          data-testid="diorama-base"
          points={pointString(mapCorners)}
          fill={baseFill}
        />
        <path
          data-testid="diorama-grid"
          d={dioramaGridPath(scene.grid.cols, scene.grid.rows)}
          fill="none"
          stroke={gridColor}
          strokeOpacity={isPaper ? 0.14 : 0.06}
          strokeWidth={1}
        />
      </g>
      <g data-layer="floor">
        {scene.primitives.filter(isGroundPrimitive).map((primitive) => (
          <GroundPrimitive key={primitive.id} primitive={primitive} />
        ))}
      </g>
      <g data-layer="objects">
        {objects.map((object) => (
          <SceneObject
            key={`${object.kind}-${object.id}`}
            object={object}
            turnTokenId={turnTokenId}
          />
        ))}
      </g>
      <g data-layer="labels">
        {labels.map((label) => (
          <text
            key={label.key}
            data-label-kind={label.kind}
            x={round(label.x)}
            y={round(label.y)}
            fontSize={round(label.fontSize)}
            fontWeight={label.fontWeight}
            letterSpacing={
              label.letterSpacing === undefined
                ? undefined
                : round(label.letterSpacing)
            }
            fill={label.fill}
            opacity={label.opacity}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {label.text}
          </text>
        ))}
        {tokenLabels.map((object) => (
          <text
            key={`token-label-${object.id}`}
            data-testid="diorama-token-label"
            data-token-label-for={object.id}
            x={round(object.geometry.label.x)}
            y={round(object.geometry.label.y)}
            fontSize={round(object.geometry.label.fontSize)}
            fontWeight={600}
            fill={SCENE_PALETTE.tokenLabel}
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeWidth={round(CELL * 0.06)}
            paintOrder="stroke"
            textAnchor="middle"
            // Подпись лежит в отдельном верхнем слое, а не в группе стендика:
            // без явной opacity полупрозрачный токен терял бы прозрачность
            // подписи, в отличие от плоской карты. При единице атрибут не
            // выводим, чтобы не менять разметку обычных токенов.
            opacity={object.token.opacity}
          >
            {object.token.label}
          </text>
        ))}
      </g>
    </svg>
  );
}

/**
 * Мемоизация: экран опрашивает payload каждые 2,5 с; ответ 304 и пульс «В
 * эфире» не должны пересобирать проекцию. Модель сцены на экране тоже
 * мемоизируется по ссылке `scene`, поэтому при 304 пропсы стабильны.
 */
export const DioramaSvg = memo(DioramaSvgComponent);
DioramaSvg.displayName = 'DioramaSvg';
