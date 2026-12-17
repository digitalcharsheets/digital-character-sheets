import { memo } from 'react';

import {
  computeDioramaOcclusion,
  DEFAULT_OCCLUSION_MODE,
  DIORAMA_CELL_PX,
  dioramaGridPath,
  dioramaHpArcPath,
  dioramaLabelLayout,
  dioramaObjects,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  OCCLUSION,
  SCENE_PALETTE,
  surfaceStyle,
  viewBoxToFrame,
  type DioramaObject,
  type DioramaPoint,
  type DioramaTokenObject,
  type DioramaWallFaceKind,
  type DioramaWallObject,
  type OcclusionMode,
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
 *
 * Перекрытия (D68): в tactical стены, закрывающие карточку токена, срезаются,
 * а токен получает полупрозрачного призрака поверх объектов; в cinematic
 * авто-логика выключена и работает только фокус (выбранный/под курсором
 * токен): его стены почти исчезают, он поднимается наверх, а передние
 * перекрывающие токены тускнеют. Карта — контент, цвета из `SCENE_PALETTE`.
 */

const CELL = DIORAMA_CELL_PX;
const HP_COLORS = {
  high: SCENE_PALETTE.hpHigh,
  mid: SCENE_PALETTE.hpMid,
  low: SCENE_PALETTE.hpLow,
} as const;

export interface DioramaSvgProps {
  scene: SceneRenderModel;
  /** Токен, чей сейчас ход: золотое кольцо на базе. */
  turnTokenId?: string | null;
  /** Под курсором (редактор/GM-RUN): поднимается наверх как focused. */
  hoveredTokenId?: string | null;
  /** Выбранные токены: focused-токены поднимаются и срезают стены. */
  focusTokenIds?: readonly string[];
  /** tactical — авто-cutaway/призраки; cinematic — только focused-логика. */
  occlusionMode?: OcclusionMode;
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

function WallObject({
  wall,
  cutaway,
  opacity,
}: {
  wall: DioramaWallObject;
  cutaway: 'auto' | 'focus' | null;
  opacity: number;
}) {
  return (
    <g
      data-testid="diorama-wall"
      data-wall-id={wall.id}
      data-cutaway={cutaway ? 'true' : undefined}
      data-cutaway-kind={cutaway ?? undefined}
      data-object-kind="wall"
      opacity={round(opacity)}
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

/**
 * Стендик токена. `variant="ghost"` — призрак перекрытого токена: те же
 * база/карточка/инициалы/HP/ход, но свои testid (`diorama-ghost-*`) и без
 * `data-token-id`, чтобы не ломать подсчёты обычных токенов и не плодить
 * дубли id.
 */
function TokenStandee({
  object,
  active,
  variant,
  focused = false,
  dimmed = false,
  occludedReason,
  opacity,
}: {
  object: DioramaTokenObject;
  active: boolean;
  variant: 'token' | 'ghost';
  focused?: boolean;
  dimmed?: boolean;
  occludedReason?: 'wall' | 'token' | 'wall+token' | null;
  opacity: number;
}) {
  const { token, geometry } = object;
  const { base, hp, turn, card, initials } = geometry;
  const hpValue = token.presentation.hp;
  const hit = Boolean(token.showHp && hpValue);
  const ratio = hit ? Math.max(0, Math.min(1, hpValue!.ratio)) : 0;
  const testId = (suffix: string) =>
    `${variant === 'ghost' ? 'diorama-ghost' : 'diorama-token'}-${suffix}`;
  const ghost = variant === 'ghost';

  return (
    <g
      data-testid={ghost ? 'diorama-token-ghost' : 'diorama-token'}
      data-token-id={ghost ? undefined : token.id}
      data-token-label={ghost ? undefined : token.label}
      data-ghost-token-id={ghost ? token.id : undefined}
      data-ghost-reason={ghost ? (occludedReason ?? 'wall') : undefined}
      data-token-kind={token.kind}
      data-token-active={active ? 'true' : 'false'}
      data-focused={focused ? 'true' : undefined}
      data-dimmed={dimmed ? 'true' : undefined}
      data-occluded={ghost ? undefined : (occludedReason ?? undefined)}
      opacity={round(opacity)}
    >
      <ellipse
        data-testid={testId('base')}
        cx={round(base.cx)}
        cy={round(base.cy)}
        rx={round(base.rx)}
        ry={round(base.ry)}
        fill={shadeHex(token.presentation.color, 0.62)}
        stroke={shadeHex(token.presentation.color, 0.42)}
        strokeWidth={round(base.strokeWidth)}
      />
      {hit ? (
        <g data-testid={testId('hp-ring')}>
          {/* Трек виден на тёмной базе/карте; прогресс — явная дуга от
              верхней точки по часовой стрелке, а не pathLength у эллипса. */}
          <ellipse
            data-testid={testId('hp-track')}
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
              data-testid={testId('hp-arc')}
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
              data-testid={testId('hp-arc')}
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
          data-testid={testId('turn-ring')}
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
        data-testid={testId('card')}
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
  occlusion,
}: {
  object: DioramaObject;
  turnTokenId: string | null | undefined;
  occlusion: ReturnType<typeof computeDioramaOcclusion>;
}) {
  if (object.kind === 'wall') {
    const wall = occlusion.walls[object.id];
    return (
      <WallObject
        wall={object}
        cutaway={wall?.cutaway ?? null}
        opacity={wall?.opacity ?? object.opacity}
      />
    );
  }
  const state = occlusion.tokens[object.id];
  const baseOpacity = object.token.opacity ?? 1;
  return (
    <TokenStandee
      object={object}
      active={Boolean(turnTokenId && object.id === turnTokenId)}
      variant="token"
      dimmed={state?.dimmed ?? false}
      occludedReason={state?.ghost ? state.reason : null}
      opacity={state?.dimmed ? baseOpacity * OCCLUSION.dimOpacity : baseOpacity}
    />
  );
}

function SceneLabel({
  label,
}: {
  label: ReturnType<typeof dioramaLabelLayout>[number];
}) {
  if (label.kind === 'token') {
    return (
      <text
        data-testid="diorama-token-label"
        data-token-label-for={label.tokenId}
        data-label-moved={label.moved ? 'true' : undefined}
        x={round(label.x)}
        y={round(label.y)}
        fontSize={round(label.fontSize)}
        fontWeight={label.fontWeight}
        fill={label.fill}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={round(CELL * 0.06)}
        paintOrder="stroke"
        textAnchor="middle"
        // Подпись лежит в отдельном верхнем слое, а не в группе стендика:
        // без явной opacity полупрозрачный токен терял бы прозрачность
        // подписи, в отличие от плоской карты. При единице атрибут не
        // выводим, чтобы не менять разметку обычных токенов.
        opacity={label.opacity}
      >
        {label.text}
      </text>
    );
  }
  return (
    <text
      data-label-kind={label.kind}
      data-label-moved={label.moved ? 'true' : undefined}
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
  );
}

function DioramaSvgComponent({
  scene,
  turnTokenId,
  hoveredTokenId,
  focusTokenIds,
  occlusionMode = DEFAULT_OCCLUSION_MODE,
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
  const viewBox = dioramaViewBox(scene);
  // `dioramaObjects` вызывается ровно один раз за рендер: по нему видно факт
  // пересборки проекции в тесте мемоизации, а `dioramaViewBox` внутри зовёт
  // локальную (не замоканную) копию.
  const objects = dioramaObjects(scene);
  const occlusion = computeDioramaOcclusion(objects, {
    focusTokenIds,
    hoveredTokenId,
    mode: occlusionMode,
  });
  const labels = dioramaLabelLayout(scene, objects, {
    focusedTokenIds: occlusion.focusedTokenIds,
    frame: viewBoxToFrame(viewBox),
  });
  const tokenObjects = new Map<string, DioramaTokenObject>();
  for (const object of objects) {
    if (object.kind === 'token') tokenObjects.set(object.id, object);
  }
  const focusedSet = new Set(occlusion.focusedTokenIds);
  const standingObjects = objects.filter(
    (object) => !(object.kind === 'token' && focusedSet.has(object.id)),
  );
  const ghostObjects = occlusion.ghostedTokenIds
    .map((id) => tokenObjects.get(id))
    .filter((object): object is DioramaTokenObject => object !== undefined);
  const focusedObjects = occlusion.raisedTokenIds
    .map((id) => tokenObjects.get(id))
    .filter((object): object is DioramaTokenObject => object !== undefined);
  const mapCorners = [
    isoProject(0, 0),
    isoProject(scene.grid.cols, 0),
    isoProject(scene.grid.cols, scene.grid.rows),
    isoProject(0, scene.grid.rows),
  ];

  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="diorama-svg"
      data-view="diorama"
      data-scene-id={scene.id}
      data-occlusion-mode={occlusion.mode}
      data-focused-token-ids={
        occlusion.focusedTokenIds.length > 0
          ? occlusion.focusedTokenIds.join(',')
          : undefined
      }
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
        {standingObjects.map((object) => (
          <SceneObject
            key={`${object.kind}-${object.id}`}
            object={object}
            turnTokenId={turnTokenId}
            occlusion={occlusion}
          />
        ))}
      </g>
      <g data-layer="ghosts">
        {ghostObjects.map((object) => {
          const state = occlusion.tokens[object.id];
          return (
            <TokenStandee
              key={`ghost-${object.id}`}
              object={object}
              active={Boolean(turnTokenId && object.id === turnTokenId)}
              variant="ghost"
              occludedReason={state?.reason ?? null}
              opacity={OCCLUSION.ghostOpacity * (object.token.opacity ?? 1)}
            />
          );
        })}
      </g>
      <g data-layer="focused">
        {focusedObjects.map((object) => (
          <TokenStandee
            key={`focused-${object.id}`}
            object={object}
            active={Boolean(turnTokenId && object.id === turnTokenId)}
            variant="token"
            focused
            opacity={object.token.opacity ?? 1}
          />
        ))}
      </g>
      <g data-layer="labels">
        {labels
          .filter((label) => label.leader !== null)
          .map((label) => (
            <line
              key={`leader-${label.key}`}
              data-testid="diorama-label-leader"
              data-leader-for={label.tokenId ?? label.key}
              x1={round(label.leader!.x1)}
              y1={round(label.leader!.y1)}
              x2={round(label.leader!.x2)}
              y2={round(label.leader!.y2)}
              stroke={
                label.kind === 'token'
                  ? SCENE_PALETTE.tokenLabel
                  : SCENE_PALETTE.zoneLabel
              }
              strokeOpacity={0.7}
              strokeWidth={round(CELL * 0.05)}
              strokeLinecap="round"
            />
          ))}
        {labels.map((label) => (
          <SceneLabel key={label.key} label={label} />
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
