import { memo, useId, useRef } from 'react';

import {
  computeDioramaOcclusion,
  DEFAULT_OCCLUSION_MODE,
  DIORAMA_AURA,
  DIORAMA_CELL_PX,
  dioramaContentBounds,
  dioramaGridPath,
  dioramaHpArcPath,
  dioramaLabelLayout,
  dioramaLabels,
  dioramaObjects,
  dioramaViewBox,
  fitFrameKey,
  isoProject,
  OCCLUSION,
  SCENE_PALETTE,
  shadeHex,
  textureBaseFillUrl,
  textureFillUrl,
  viewBoxToFrame,
  wallFaceBaseColor,
  wallFacePatternSurface,
  type DioramaObject,
  type DioramaTokenObject,
  type DioramaWallDashEdge,
  type DioramaWallObject,
  type OcclusionMode,
  type SceneFitMode,
  type SceneRenderModel,
  type SceneTexture,
  type TokenMotionSource,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import {
  GroundPrimitive,
  isGroundPrimitive,
  pointString,
  round,
} from './diorama-ground';
import { LabelLines, LabelTitle } from './scene-label-text';
import { SceneTextureDefs } from './scene-texture-defs';
import { TokenMotionRunner } from './scene-token-motion';
import { useSceneFitFrame } from './use-fit-view';

/**
 * ─── LANDMARK: DIORAMA SVG ────────────────────────────────────────────────
 * ТВ-диорама: изометрия пола/сетки/воды/зон, экструдированные стены всех
 * wall-форм (включая замкнутые и открытые кривые), токены-стендики с
 * HP/ход-кольцами и подписи поверх геометрии.
 * Компонент чистый и получает только `SceneRenderModel` из allowlist-вида
 * (скрытые токены отфильтрованы сервером и дополнительно не рисуются).
 *
 * Перекрытия: в tactical стены, закрывающие карточку НЕ-focused токена,
 * срезаются (×0.3), а токен получает полупрозрачного призрака поверх
 * объектов. Focused-токен (выбранный/под курсором, а на ТВ — текущий ход в
 * tactical) поднимается наверх и не дублируется; его перекрывающие передние
 * токены тускнеют, а стены, рисующиеся после него, не срезаются — их плавно
 * прорезает радиальная аура-маска вокруг токена. В cinematic авто-логика
 * выключена: без фокуса всё цельное, с фокусом работает только focused-
 * логика (подъём, притухание и аура). Карта — контент, цвета из
 * `SCENE_PALETTE`.
 */

const CELL = DIORAMA_CELL_PX;
const HP_COLORS = {
  high: SCENE_PALETTE.hpHigh,
  mid: SCENE_PALETTE.hpMid,
  low: SCENE_PALETTE.hpLow,
} as const;
/**
 * Кромка пунктирной стены: светлее верхней грани (`wallEdge`), иначе штрих
 * сливается с заливкой top-грани, но остаётся в семье цветов стены.
 */
const WALL_DASH_COLOR = shadeHex(SCENE_PALETTE.wallEdge, 1.8);

export interface DioramaSvgProps {
  scene: SceneRenderModel;
  /** Токен, чей сейчас ход: золотое кольцо на базе. */
  turnTokenId?: string | null;
  /** Под курсором (редактор/GM-RUN): поднимается наверх как focused. */
  hoveredTokenId?: string | null;
  /** Выбранные токены: focused-токены поднимаются, а стены перед ними получают ауру. */
  focusTokenIds?: readonly string[];
  /** tactical — авто-cutaway/призраки; cinematic — только focused-логика. */
  occlusionMode?: OcclusionMode;
  /**
   * Режим кадра: `grid` (дефолт) — полный viewBox; `content` —
   * авто-кадр по занятому месту (пол/стены/фигуры/подписи/стендики + маржа).
   * Гибрид: статика задаёт базу, токены расширяют кадр и не сжимают его.
   */
  fit?: SceneFitMode;
  /** Аспект контейнера для вписывания кадра (ТВ — 4/3); без него — по контенту. */
  fitAspect?: number;
  /**
   * Источник движения токенов: передаёт только `/display`. Без него DOM и
   * вычисления рендерера прежние, а анимация идёт подпиской, не повторным
   * рендером и не пересчётом проекции.
   */
  tokenMotion?: TokenMotionSource | null;
  className?: string;
}

/** Безопасный фрагмент SVG-id: id сцены и токена приходят из документа. */
function svgIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/gu, '-');
}

interface AuraFocus {
  tokenId: string;
  cx: number;
  cy: number;
}

/**
 * Маска ауры focused-токенов: белый фон оставляет стены видимыми, а
 * радиальные градиенты в центрах карточек гасят их вокруг токена (чёрный —
 * стена скрыта, белый — видна). Один `<mask>` на сцену, по кругу-градиенту на
 * каждый focused-токен; `userSpaceOnUse` делает радиус и центр независимыми
 * от габаритов круга, а id детерминирован по сцене — разметка стабильна для
 * snapshot и повторного рендера.
 */
function AuraMask({
  maskId,
  viewBox,
  focuses,
}: {
  maskId: string;
  viewBox: string;
  focuses: readonly AuraFocus[];
}) {
  const [x, y, width, height] = viewBox.split(/\s+/u).map(Number);
  const radius = round(CELL * DIORAMA_AURA.radiusCells);
  const gradientId = (tokenId: string) => `${maskId}-${svgIdPart(tokenId)}`;
  return (
    <defs>
      {focuses.map((focus) => (
        <radialGradient
          key={gradientId(focus.tokenId)}
          id={gradientId(focus.tokenId)}
          data-testid="diorama-aura-gradient"
          gradientUnits="userSpaceOnUse"
          cx={round(focus.cx)}
          cy={round(focus.cy)}
          r={radius}
        >
          {DIORAMA_AURA.stops.map((stop) => (
            <stop
              key={stop.offset}
              offset={stop.offset}
              stopColor={stop.color}
            />
          ))}
        </radialGradient>
      ))}
      <mask
        id={maskId}
        data-testid="diorama-aura-mask"
        maskUnits="userSpaceOnUse"
        x={x}
        y={y}
        width={width}
        height={height}
      >
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          fill={SCENE_PALETTE.dioramaMask}
        />
        {focuses.map((focus) => (
          <circle
            key={focus.tokenId}
            data-aura-token={focus.tokenId}
            cx={round(focus.cx)}
            cy={round(focus.cy)}
            r={radius}
            fill={`url(#${gradientId(focus.tokenId)})`}
          />
        ))}
      </mask>
    </defs>
  );
}

/**
 * `d` пунктира стены: по подпути на каждую видимую кромку. Один `<path>` на
 * объект, а не элемент на ребро: у эллипса-стены 48 призм и десятки кубов,
 * и лишние узлы на объект заметны на плотной сцене.
 */
function wallDashPath(edges: readonly DioramaWallDashEdge[]): string {
  return edges
    .map(
      (edge) =>
        `M ${round(edge.from.x)} ${round(edge.from.y)} L ${round(edge.to.x)} ${round(edge.to.y)}`,
    )
    .join(' ');
}

function WallObject({
  wall,
  cutaway,
  opacity,
  aura,
  auraFor,
  maskId,
  texture,
  texturePrefix,
}: {
  wall: DioramaWallObject;
  cutaway: 'auto' | null;
  opacity: number;
  aura: boolean;
  auraFor: readonly string[];
  maskId: string | null;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  // `data-cutaway` — только реальный авто-срез; aura-стена может быть и
  // авто-срезанной (если закрывает ещё и не-focused токен), и тогда на ней
  // одновременно opacity ×0.3 и маска ауры.
  const masked = aura && maskId !== null;
  return (
    <g
      data-testid="diorama-wall"
      data-wall-id={wall.id}
      data-cutaway={cutaway ? 'true' : undefined}
      data-cutaway-kind={cutaway ?? undefined}
      data-aura={masked ? 'true' : undefined}
      data-aura-for={masked ? auraFor.join(',') : undefined}
      mask={masked ? `url(#${maskId})` : undefined}
      data-object-kind="wall"
      opacity={round(opacity)}
    >
      {wall.faces.map((face, index) => (
        <polygon
          key={`${wall.id}-${face.kind}-${index}`}
          data-wall-face={face.kind}
          points={pointString(face.points)}
          fill={
            texture === 'off'
              ? wallFaceBaseColor(face.kind)
              : textureFillUrl(texturePrefix, wallFacePatternSurface(face.kind))
          }
        />
      ))}
      {wall.dash ? (
        // Пунктир лежит внутри группы стены: opacity, cutaway-срез и
        // аура-маска применяются к кромкам вместе с гранями.
        <path
          data-wall-dash="true"
          d={wallDashPath(wall.dash.edges)}
          fill="none"
          stroke={WALL_DASH_COLOR}
          strokeWidth={round(wall.dash.strokeWidth)}
          strokeDasharray={wall.dash.dashArray}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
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
  auraMaskId,
  texture,
  texturePrefix,
}: {
  object: DioramaObject;
  turnTokenId: string | null | undefined;
  occlusion: ReturnType<typeof computeDioramaOcclusion>;
  auraMaskId: string | null;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  if (object.kind === 'wall') {
    const wall = occlusion.walls[object.id];
    return (
      <WallObject
        wall={object}
        cutaway={wall?.cutaway ?? null}
        opacity={wall?.opacity ?? object.opacity}
        aura={wall?.aura ?? false}
        auraFor={wall?.auraFor ?? []}
        maskId={auraMaskId}
        texture={texture}
        texturePrefix={texturePrefix}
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

/**
 * Общие `data-label-*` и `aria-label` подписи диорамы: токен и зона/метка
 * используют один набор хуков для тестов и доступности.
 */
function labelDataAttrs(label: ReturnType<typeof dioramaLabelLayout>[number]): {
  'data-label-moved': 'true' | undefined;
  'data-label-truncated': 'true' | undefined;
  'data-label-unplaced': 'true' | undefined;
  'aria-label': string;
} {
  return {
    'data-label-moved': label.moved ? 'true' : undefined,
    'data-label-truncated': label.truncated ? 'true' : undefined,
    'data-label-unplaced': label.unplaced ? 'true' : undefined,
    'aria-label': label.fullText,
  };
}

function SceneLabel({
  label,
  paper,
}: {
  label: ReturnType<typeof dioramaLabelLayout>[number];
  /**
   * Сцена на бумаге: золотые подписи зон и меток без обводки дают на
   * `paperBase` 1.65–1.95:1, поэтому им, как и подписям токенов, нужна
   * тёмная обводка. На тёмном камне разметка прежняя.
   */
  paper: boolean;
}) {
  // Полный текст всегда доступен ассистивным технологиям; при переносе или
  // усечении добавляется SVG-`<title>` с полным текстом для подсказки.
  const tooltip = (
    <LabelTitle
      lines={label.lines}
      truncated={label.truncated}
      fullText={label.fullText}
    />
  );
  if (label.kind === 'token') {
    return (
      <text
        data-testid="diorama-token-label"
        data-token-label-for={label.tokenId}
        {...labelDataAttrs(label)}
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
        {tooltip}
        <LabelLines
          lines={label.lines}
          x={label.x}
          y={label.y}
          lineHeight={label.lineHeight}
          baseline="alphabetic"
        />
      </text>
    );
  }
  return (
    <text
      data-label-kind={label.kind}
      {...labelDataAttrs(label)}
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
      {...(paper
        ? {
            stroke: SCENE_PALETTE.tokenLabelHalo,
            strokeWidth: round(CELL * 0.06),
            paintOrder: 'stroke' as const,
          }
        : {})}
      opacity={label.opacity}
      textAnchor="middle"
      dominantBaseline="middle"
    >
      {tooltip}
      <LabelLines
        lines={label.lines}
        x={label.x}
        y={label.y}
        lineHeight={label.lineHeight}
        baseline="middle"
      />
    </text>
  );
}

function DioramaSvgComponent({
  scene,
  turnTokenId,
  hoveredTokenId,
  focusTokenIds,
  occlusionMode = DEFAULT_OCCLUSION_MODE,
  fit,
  fitAspect,
  tokenMotion,
  className,
}: DioramaSvgProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const isPaper = scene.background === 'paper';
  // Префикс паттернов уникален для экземпляра: ТВ, превью и канвас могут
  // рисовать одну сцену одновременно, а дубли id ломают ссылку url(#…).
  // `useId` в SSR/CSR содержит служебные символы — оставляем только валидные
  // для XML id, как у сетки плоской карты.
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/gu, '');
  const texture = scene.texture;
  const texturePrefix = `scene-tex-${svgIdPart(scene.id)}-${instanceId}`;
  const baseFill =
    textureBaseFillUrl(texture, texturePrefix, scene.background, 'diorama') ??
    (scene.background === 'none'
      ? 'transparent'
      : isPaper
        ? SCENE_PALETTE.paperBase
        : SCENE_PALETTE.mapBase);
  const gridColor = isPaper ? SCENE_PALETTE.gridOnPaper : SCENE_PALETTE.grid;
  const fitContent = fit === 'content';
  // `dioramaObjects` вызывается ровно один раз за рендер: по нему видно факт
  // пересборки проекции в тесте мемоизации, а `dioramaViewBox` внутри зовёт
  // локальную (не замоканную) копию. В режиме авто-кадра те же объекты и
  // подписи идут в content-bounds, чтобы не проецировать сцену второй раз.
  const objects = dioramaObjects(scene);
  const content = fitContent
    ? dioramaContentBounds(scene, { objects, labels: dioramaLabels(scene) })
    : null;
  const fitFrame = useSceneFitFrame(
    fitFrameKey(scene.id, content?.static ?? null, 'diorama'),
    content?.static ?? null,
    content?.dynamic ?? null,
    { fit, fitAspect },
  );
  const viewBox = dioramaViewBox(scene, { fit, fitAspect, frame: fitFrame });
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
  // В cinematic occlusion.order учитывает «перед/за стеной»: длинный сегмент
  // стены не рисуется под токеном, который стоит за ним.
  const objectById = new Map(objects.map((object) => [object.id, object]));
  const orderedObjects = occlusion.order
    .map((id) => objectById.get(id))
    .filter((object): object is DioramaObject => object !== undefined);
  const focusedSet = new Set(occlusion.focusedTokenIds);
  const standingObjects = orderedObjects.filter(
    (object) => !(object.kind === 'token' && focusedSet.has(object.id)),
  );
  const ghostObjects = occlusion.ghostedTokenIds
    .map((id) => tokenObjects.get(id))
    .filter((object): object is DioramaTokenObject => object !== undefined);
  const focusedObjects = occlusion.raisedTokenIds
    .map((id) => tokenObjects.get(id))
    .filter((object): object is DioramaTokenObject => object !== undefined);
  // Аура: круги-градиенты центрируются по карточке focused-токена, поэтому
  // геометрия берётся из уже спроецированных объектов, а не пересчитывается.
  const auraFocuses: AuraFocus[] = occlusion.auraFocusIds
    .map((id) => tokenObjects.get(id))
    .filter((object): object is DioramaTokenObject => object !== undefined)
    .map((object) => ({
      tokenId: object.id,
      cx: object.geometry.card.x + object.geometry.card.width / 2,
      cy: object.geometry.card.y + object.geometry.card.height / 2,
    }));
  const auraMaskId =
    auraFocuses.length > 0 ? `diorama-aura-${svgIdPart(scene.id)}` : null;
  const mapCorners = [
    isoProject(0, 0),
    isoProject(scene.grid.cols, 0),
    isoProject(scene.grid.cols, scene.grid.rows),
    isoProject(0, scene.grid.rows),
  ];

  return (
    <svg
      ref={svgRef}
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="diorama-svg"
      data-view="diorama"
      data-fit={fitContent ? 'content' : undefined}
      data-texture={texture}
      data-scene-id={scene.id}
      data-occlusion-mode={occlusion.mode}
      data-focused-token-ids={
        occlusion.focusedTokenIds.length > 0
          ? occlusion.focusedTokenIds.join(',')
          : undefined
      }
      data-aura-focus-ids={
        occlusion.auraFocusIds.length > 0
          ? occlusion.auraFocusIds.join(',')
          : undefined
      }
      className={cn(
        'pointer-events-none block h-full w-full select-none',
        className,
      )}
    >
      {texture === 'off' ? null : (
        <defs>
          <SceneTextureDefs
            texture={texture}
            prefix={texturePrefix}
            background={scene.background}
            renderer="diorama"
          />
        </defs>
      )}
      {auraMaskId ? (
        <AuraMask maskId={auraMaskId} viewBox={viewBox} focuses={auraFocuses} />
      ) : null}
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
          <GroundPrimitive
            key={primitive.id}
            primitive={primitive}
            texture={texture}
            texturePrefix={texturePrefix}
          />
        ))}
      </g>
      <g data-layer="objects">
        {standingObjects.map((object) => (
          <SceneObject
            key={`${object.kind}-${object.id}`}
            object={object}
            turnTokenId={turnTokenId}
            occlusion={occlusion}
            auraMaskId={auraMaskId}
            texture={texture}
            texturePrefix={texturePrefix}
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
              // На бумаге светлая/золотая выноска теряется в фоне — там она
              // тёмная, как обводка подписей.
              stroke={
                isPaper
                  ? SCENE_PALETTE.tokenLabelHalo
                  : label.kind === 'token'
                    ? SCENE_PALETTE.tokenLabel
                    : SCENE_PALETTE.zoneLabel
              }
              strokeOpacity={0.7}
              strokeWidth={round(CELL * 0.05)}
              strokeLinecap="round"
            />
          ))}
        {labels.map((label) => (
          <SceneLabel key={label.key} label={label} paper={isPaper} />
        ))}
      </g>
      {tokenMotion ? (
        <TokenMotionRunner
          source={tokenMotion}
          svgRef={svgRef}
          tokens={scene.tokens}
          mode="diorama"
        />
      ) : null}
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
