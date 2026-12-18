import { memo, useId } from 'react';

import {
  activeSceneMatrix,
  applyMatrix,
  arcPrimitiveToSvgD,
  computeFlatOcclusion,
  contoursToSvgD,
  declutterLabels,
  decomposeSceneMatrix,
  DEFAULT_OCCLUSION_MODE,
  fitLabelAnchor,
  fitLabelCenterX,
  fitLabelCenterY,
  LABEL_EDGE_PAD,
  labelTransformValue,
  pathPrimitiveToSvgD,
  pathSurfaceLayers,
  pathToSvgD,
  primitiveBounds,
  primitiveWorldBounds,
  roundLabelMetric,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  SKEW_MATRIX,
  skewViewBox,
  surfaceStyle,
  toWorldContours,
  type LabelCandidate,
  type LabelPlacement,
  type LabelTransformParts,
  type OcclusionMode,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneRenderToken,
  type SceneShapePrimitive,
  type SurfaceStyle,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { TokenGhost, TokenGlyph, tokenRadius } from './scene-token-layer';
import {
  SceneTransformOverlay,
  type SceneTransformOverlaySpec,
} from './scene-transform-overlay';

/**
 * ─── LANDMARK: SCENE SVG ──────────────────────────────────────────────────
 * Векторная карта без картинок: сетка, примитивы схемы v2 и токены из JSON.
 * Компонент чистый (без состояния и запросов), поэтому его же использует
 * редактор сцены; экран лишь передаёт отфильтрованные сервером токены.
 *
 * Геометрия отделена от роли: заливка/обводка выбирается по `role`, а фигура
 * может быть прямоугольником, эллипсом, полигоном, линией или кривой. Карта — контент:
 * цвета берутся из `SCENE_PALETTE`, а не из токенов темы, чтобы светлая тема
 * не превращала «тёмный камень» в белую доску.
 *
 * Перекрытия (D68): токены рисуются по базе (`y+size`, затем `x+size/2`, id);
 * focused (выделение ∪ hover) поднимается наверх и тушит перекрывающих его
 * передних; в tactical задний перекрытый токен получает призрака поверх
 * токенов; подписи живут отдельным верхним слоем и разводятся выносками.
 */

const CELL = SCENE_CELL_PX;

export interface SceneSvgProps {
  scene: SceneRenderModel;
  /** Токен, чей сейчас ход: рисуется кольцом. */
  turnTokenId?: string | null;
  /** Токен под курсором (редактор/GM-RUN): поднимается как focused. */
  hoveredTokenId?: string | null;
  /** tactical — призраки перекрытых; cinematic — только focused-логика. */
  occlusionMode?: OcclusionMode;
  /** Выбранные в редакторе примитивы: показываются пунктирной рамкой. */
  selectedPrimitiveIds?: string[];
  /** Выбранные токены: focused + рамка вокруг клетки токена. */
  selectedTokenIds?: string[];
  /**
   * Оверлей трансформации редактора: ориентированная рамка/мировой AABB,
   * 4 ручки, ручка поворота и индикатор угла. Для его `ids`
   * `primitive-selection` не рисуется; без оверлея (read-only, не «Выбор»,
   * множественное/смешанное выделение) остаётся прежняя рамка. Вне
   * редактора (ТВ, игрок, превью) проп не передаётся.
   */
  transformOverlay?: SceneTransformOverlaySpec | null;
  /**
   * `skew` — третье ТВ-представление: та же плоская карта под матрицей 30°,
   * без экструзии стен и стендиков (DIORAMA §5.0, вариант B). Редактор и
   * галерея используют плоский вид по умолчанию.
   */
  view?: 'flat' | 'skew';
  /**
   * Явный viewBox в пикселях для обрезанного превью (например, булевых
   * операций): позволяет показать только изменяемый элемент, а не всю сцену.
   * Не влияет на плоский/скос-рендер, если не передан.
   */
  cropViewBox?: string;
  className?: string;
}

function toPoints(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x * CELL},${point.y * CELL}`).join(' ');
}

const ZONE_LABEL_FONT = CELL * 0.24;
const TOKEN_LABEL_FONT = CELL * 0.26;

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

/** Атрибуты SVG-элемента из общего стиля роли и прозрачности примитива. */
function paintFor(style: SurfaceStyle, opacity: number) {
  return {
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
    opacity,
  };
}

/**
 * Фигура с матрицей: мировой путь по `toWorldContours`, `d` — в пикселях
 * viewBox. `L`/`C`/`A` остаются собой (дуга под skew — всё ещё `A`), а
 * толщина/пунктир/прозрачность берутся из того же `surfaceStyle`, что у
 * локального рендера: стиль задан в клетках и матрицей не масштабируется.
 * `path` со смешанными контурами делится на слои, как в identity-ветке.
 */
function WorldShapePrimitive({
  primitive,
}: {
  primitive: SceneShapePrimitive;
}) {
  const contours = toWorldContours(primitive);
  if (primitive.kind === 'path') {
    const layers = pathSurfaceLayers(primitive);
    if (layers.whole) {
      return (
        <path
          d={contoursToSvgD(contours, CELL)}
          fillRule="evenodd"
          {...paintFor(layers.whole, primitive.opacity)}
        />
      );
    }
    const closed = contours.filter((contour) => contour.closed);
    const open = contours.filter((contour) => !contour.closed);
    return (
      <>
        {layers.closed && closed.length > 0 ? (
          <path
            d={contoursToSvgD(closed, CELL)}
            fillRule="evenodd"
            {...paintFor(layers.closed, primitive.opacity)}
          />
        ) : null}
        {layers.open && open.length > 0 ? (
          <path
            d={contoursToSvgD(open, CELL)}
            {...paintFor(layers.open, primitive.opacity)}
          />
        ) : null}
      </>
    );
  }
  // arc: замкнутая — заливка/обводка по роли, открытая — только обводка
  // (`surfaceStyle` уже отдаёт `fill: none`); rect/ellipse/polygon(+holes)/
  // polyline — один evenodd-путь по мировым контурам.
  return (
    <path
      d={contoursToSvgD(contours, CELL)}
      fillRule="evenodd"
      {...paintFor(surfaceStyle(primitive), primitive.opacity)}
    />
  );
}

function ShapePrimitive({ primitive }: { primitive: ScenePrimitive }) {
  if (primitive.kind === 'label') return null;
  if (activeSceneMatrix(primitive)) {
    return <WorldShapePrimitive primitive={primitive} />;
  }

  if (primitive.kind === 'arc') {
    // Дуга — честная SVG-`A` без ломаной: при скосе аффинный образ эллипса
    // остаётся эллипсом, поэтому внешняя матрица дугу не портит.
    return (
      <path
        d={arcPrimitiveToSvgD(primitive)}
        fillRule="evenodd"
        {...paintFor(surfaceStyle(primitive), primitive.opacity)}
      />
    );
  }

  if (primitive.kind === 'path') {
    // Замкнутые контуры — заливка/дырки (evenodd), открытые — линии.
    // Смешанный путь рисуется двумя элементами: одним `<path>` заливка
    // задела бы открытые подпути мнимой замыкающей хордой.
    const layers = pathSurfaceLayers(primitive);
    if (layers.whole) {
      return (
        <path
          d={pathToSvgD(primitive)}
          fillRule="evenodd"
          {...paintFor(layers.whole, primitive.opacity)}
        />
      );
    }
    return (
      <>
        {layers.closed ? (
          <path
            d={pathPrimitiveToSvgD(primitive, 'closed')}
            fillRule="evenodd"
            {...paintFor(layers.closed, primitive.opacity)}
          />
        ) : null}
        {layers.open ? (
          <path
            d={pathPrimitiveToSvgD(primitive, 'open')}
            {...paintFor(layers.open, primitive.opacity)}
          />
        ) : null}
      </>
    );
  }

  // Старые фигуры: стиль роли — из общего модуля, чтобы flat и диорама не
  // расходились в пунктире и цветах (door/hazard пунктирны везде, decor
  // обводится своим цветом).
  const paint = paintFor(surfaceStyle(primitive), primitive.opacity);

  if (primitive.kind === 'rect') {
    return (
      <rect
        x={primitive.x * CELL}
        y={primitive.y * CELL}
        width={primitive.w * CELL}
        height={primitive.h * CELL}
        {...paint}
      />
    );
  }

  if (primitive.kind === 'ellipse') {
    return (
      <ellipse
        cx={primitive.cx * CELL}
        cy={primitive.cy * CELL}
        rx={primitive.rx * CELL}
        ry={primitive.ry * CELL}
        {...paint}
      />
    );
  }

  const points = toPoints(primitive.points);
  if (primitive.kind === 'polygon') {
    if (primitive.holes && primitive.holes.length > 0) {
      const path = [primitive.points, ...primitive.holes]
        .map((ring) => `M ${toPoints(ring).replaceAll(' ', ' L ')} Z`)
        .join(' ');
      return <path d={path} fillRule="evenodd" {...paint} />;
    }
    return <polygon points={points} {...paint} />;
  }

  return <polyline points={points} {...paint} />;
}

interface FlatLabelBase {
  candidate: LabelCandidate;
  kind: 'label' | 'zone' | 'token';
  primitiveId?: string;
  token?: SceneRenderToken;
  fontWeight: number;
  fill: string;
  opacity?: number;
  /**
   * Поворот/масштаб метки с матрицей. `scaleY` — модуль: отражение глифы не
   * зеркалит, а skew не переносится; кегль и `letterSpacing` уже умножены на
   * `scaleY`, горизонтальный масштаб добавляет `labelTransformValue`.
   */
  transform?: LabelTransformParts;
}

interface FlatLabelEntry extends FlatLabelBase {
  placement: LabelPlacement;
}

/**
 * Все подписи плоской карты: метки, подписи зон и подписи токенов. Сначала
 * считаются базовые позиции (с прижатием к краям карты), затем общая
 * разводка по вертикали: focused-подписи важнее токенов, токены — зон.
 */
function buildFlatLabels({
  scene,
  orderedTokens,
  focusedTokenIds,
  frameWidth,
  frameHeight,
}: {
  scene: SceneRenderModel;
  orderedTokens: SceneRenderToken[];
  focusedTokenIds: readonly string[];
  frameWidth: number;
  frameHeight: number;
}): FlatLabelEntry[] {
  const focused = new Set(focusedTokenIds);
  const bases: FlatLabelBase[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      const fontSize = CELL * 0.3 * (primitive.size ?? 1);
      const letterSpacing = CELL * 0.04 * (primitive.size ?? 1);
      const matrix = activeSceneMatrix(primitive);
      if (matrix) {
        // Метка с матрицей: якорь — мировой образ точки, прижатие к краям и
        // разводка — по мировому AABB отрисованной рамки (как bounds/hit).
        // Кегль и шаг несут вертикальный масштаб, горизонтальный — в
        // transform; наклон глифов и отражение не переносятся.
        const anchor = applyMatrix(matrix, primitive);
        const bounds = primitiveWorldBounds(primitive);
        const placed = fitLabelAnchor(bounds, anchor, frameWidth, frameHeight);
        const parts = decomposeSceneMatrix(matrix);
        const scaleY = Math.abs(parts.scaleY);
        bases.push({
          candidate: {
            key: `label-${primitive.id}`,
            text: primitive.text,
            x: placed.x * CELL,
            y: placed.y * CELL,
            fontSize: roundLabelMetric(fontSize * scaleY),
            letterSpacing: roundLabelMetric(letterSpacing * scaleY),
            boxWidth: bounds.w * CELL,
            boxHeight: bounds.h * CELL,
            priority: 2,
            baseline: 'middle',
          },
          kind: 'label',
          primitiveId: primitive.id,
          fontWeight: 700,
          fill: SCENE_PALETTE.markerLabel,
          opacity: primitive.opacity,
          transform: {
            angle: parts.angle,
            scaleX: parts.scaleX,
            scaleY,
          },
        });
        continue;
      }
      bases.push({
        candidate: {
          key: `label-${primitive.id}`,
          text: primitive.text,
          x: fitLabelCenterX(
            primitive.x * CELL,
            frameWidth,
            primitive.text,
            fontSize,
            letterSpacing,
          ),
          y: fitLabelCenterY(primitive.y * CELL, frameHeight, fontSize),
          fontSize,
          letterSpacing,
          priority: 2,
          baseline: 'middle',
        },
        kind: 'label',
        primitiveId: primitive.id,
        fontWeight: 700,
        fill: SCENE_PALETTE.markerLabel,
        opacity: primitive.opacity,
      });
      continue;
    }
    if (!primitive.label) continue;
    const bounds = primitiveBounds(primitive);
    bases.push({
      candidate: {
        key: `zone-${primitive.id}`,
        text: primitive.label,
        x: fitLabelCenterX(
          (bounds.x + bounds.w / 2) * CELL,
          frameWidth,
          primitive.label,
          ZONE_LABEL_FONT,
        ),
        y: fitLabelCenterY(
          (bounds.y + bounds.h / 2) * CELL,
          frameHeight,
          ZONE_LABEL_FONT,
        ),
        fontSize: ZONE_LABEL_FONT,
        priority: 2,
        baseline: 'middle',
      },
      kind: 'zone',
      primitiveId: primitive.id,
      fontWeight: 600,
      fill: SCENE_PALETTE.zoneLabel,
    });
  }
  for (const token of orderedTokens) {
    const radius = tokenRadius(token.size);
    const cx = (token.x + token.size / 2) * CELL;
    const cy = (token.y + token.size / 2) * CELL;
    bases.push({
      candidate: {
        key: `token-label-${token.id}`,
        text: token.label,
        x: fitLabelCenterX(cx, frameWidth, token.label, TOKEN_LABEL_FONT),
        y: tokenLabelY(cy, radius, frameHeight, TOKEN_LABEL_FONT),
        fontSize: TOKEN_LABEL_FONT,
        priority: focused.has(token.id) ? 0 : 1,
        baseline: 'alphabetic',
      },
      kind: 'token',
      token,
      fontWeight: 600,
      fill: SCENE_PALETTE.tokenLabel,
      opacity: token.opacity,
    });
  }
  const placements = declutterLabels(
    bases.map((base) => base.candidate),
    { minX: 0, minY: 0, maxX: frameWidth, maxY: frameHeight },
  );
  return bases.map((base, index) => ({
    ...base,
    placement: placements[index],
  }));
}

function FlatLabel({ entry }: { entry: FlatLabelEntry }) {
  const { placement } = entry;
  if (entry.kind === 'token' && entry.token) {
    const token = entry.token;
    return (
      <text
        data-testid="token-label"
        x={placement.x}
        y={placement.y}
        fontSize={TOKEN_LABEL_FONT}
        fontWeight={600}
        fill={SCENE_PALETTE.tokenLabel}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.06}
        paintOrder="stroke"
        textAnchor="middle"
        data-token-label-for={token.id}
        data-label-moved={placement.moved ? 'true' : undefined}
        opacity={entry.opacity}
      >
        {token.label}
      </text>
    );
  }
  const fontSize = entry.candidate.fontSize;
  const text = entry.candidate.text;
  if (entry.kind === 'label') {
    const transform = entry.transform
      ? labelTransformValue(entry.transform, placement.x, placement.y)
      : undefined;
    return (
      <g data-primitive-id={entry.primitiveId} data-primitive-kind="label">
        <text
          x={placement.x}
          y={placement.y}
          fontSize={fontSize}
          fontWeight={entry.fontWeight}
          letterSpacing={entry.candidate.letterSpacing}
          fill={entry.fill}
          textAnchor="middle"
          dominantBaseline="middle"
          opacity={entry.opacity}
          data-label-kind="label"
          data-label-moved={placement.moved ? 'true' : undefined}
          {...(transform === undefined ? {} : { transform })}
        >
          {text}
        </text>
      </g>
    );
  }
  return (
    <text
      x={placement.x}
      y={placement.y}
      fontSize={fontSize}
      fontWeight={entry.fontWeight}
      fill={entry.fill}
      textAnchor="middle"
      dominantBaseline="middle"
      data-label-kind="zone"
      data-label-moved={placement.moved ? 'true' : undefined}
    >
      {text}
    </text>
  );
}

function FlatLabelLeader({ entry }: { entry: FlatLabelEntry }) {
  const leader = entry.placement.leader;
  if (!leader) return null;
  if (entry.kind === 'token' && entry.token) {
    return (
      <line
        data-testid="token-label-leader"
        data-token-label-for={entry.token.id}
        x1={leader.x1}
        y1={leader.y1}
        x2={leader.x2}
        y2={leader.y2}
        stroke={SCENE_PALETTE.tokenLabel}
        strokeOpacity={0.7}
        strokeWidth={CELL * 0.04}
        strokeLinecap="round"
      />
    );
  }
  return (
    <line
      data-testid="zone-label-leader"
      data-label-for={entry.primitiveId}
      x1={leader.x1}
      y1={leader.y1}
      x2={leader.x2}
      y2={leader.y2}
      stroke={SCENE_PALETTE.zoneLabel}
      strokeOpacity={0.7}
      strokeWidth={CELL * 0.04}
      strokeLinecap="round"
    />
  );
}

function SceneSvgComponent({
  scene,
  turnTokenId,
  hoveredTokenId,
  occlusionMode = DEFAULT_OCCLUSION_MODE,
  selectedPrimitiveIds,
  selectedTokenIds,
  transformOverlay,
  view = 'flat',
  cropViewBox,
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

  const occlusion = computeFlatOcclusion(scene.tokens, {
    selectedTokenIds,
    hoveredTokenId,
    mode: occlusionMode,
  });
  const focusedSet = new Set(occlusion.focusedTokenIds);
  const tokenById = new Map(scene.tokens.map((token) => [token.id, token]));
  const orderedTokens = occlusion.order
    .map((id) => tokenById.get(id))
    .filter((token): token is SceneRenderToken => token !== undefined);
  const regularTokens = orderedTokens.filter(
    (token) => !focusedSet.has(token.id),
  );
  const focusedTokens = orderedTokens.filter((token) =>
    focusedSet.has(token.id),
  );
  const ghostTokens = occlusion.ghostedTokenIds
    .map((id) => tokenById.get(id))
    .filter((token): token is SceneRenderToken => token !== undefined);
  const flatLabels = buildFlatLabels({
    scene,
    orderedTokens,
    focusedTokenIds: occlusion.focusedTokenIds,
    frameWidth: width,
    frameHeight: height,
  });
  const shapePrimitives = scene.primitives.filter(
    (primitive) => primitive.kind !== 'label',
  );
  // Цель оверлея получает ориентированную рамку/ручки вместо прежней
  // `primitive-selection`; остальные выбранные (мультивыделение, read-only)
  // сохраняют пунктирный прямоугольник.
  const overlayIds = new Set(transformOverlay?.ids ?? []);

  return (
    <svg
      viewBox={
        cropViewBox ??
        (isSkew
          ? skewViewBox(width, height, CELL * 0.7)
          : `0 0 ${width} ${height}`)
      }
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="display-scene"
      data-view={view}
      data-occlusion-mode={occlusion.mode}
      data-focused-token-ids={
        occlusion.focusedTokenIds.length > 0
          ? occlusion.focusedTokenIds.join(',')
          : undefined
      }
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
        {shapePrimitives.map((primitive) => (
          <g
            key={primitive.id}
            data-primitive-id={primitive.id}
            data-primitive-kind={primitive.kind}
          >
            <ShapePrimitive primitive={primitive} />
          </g>
        ))}
        {(selectedPrimitiveIds ?? []).map((selectedId) => {
          if (overlayIds.has(selectedId)) return null;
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
        {transformOverlay ? (
          <SceneTransformOverlay
            frame={transformOverlay.frame}
            rotateLabel={transformOverlay.rotateLabel}
            angle={transformOverlay.angle}
          />
        ) : null}
        <g data-layer="tokens">
          {regularTokens.map((token) => (
            <TokenGlyph
              key={token.id}
              token={token}
              active={token.id === turnTokenId}
              focused={false}
              dimmed={occlusion.tokens[token.id]?.dimmed ?? false}
              overlapped={occlusion.tokens[token.id]?.ghost ?? false}
            />
          ))}
        </g>
        <g data-layer="ghosts">
          {ghostTokens.map((token) => (
            <TokenGhost
              key={`ghost-${token.id}`}
              token={token}
              active={token.id === turnTokenId}
            />
          ))}
        </g>
        <g data-layer="focused">
          {focusedTokens.map((token) => (
            <TokenGlyph
              key={token.id}
              token={token}
              active={token.id === turnTokenId}
              focused
              dimmed={false}
              overlapped={false}
            />
          ))}
        </g>
        <g data-layer="labels">
          {flatLabels
            .filter((entry) => entry.placement.leader !== null)
            .map((entry) => (
              <FlatLabelLeader
                key={`leader-${entry.candidate.key}`}
                entry={entry}
              />
            ))}
          {flatLabels.map((entry) => (
            <FlatLabel key={entry.candidate.key} entry={entry} />
          ))}
        </g>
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
