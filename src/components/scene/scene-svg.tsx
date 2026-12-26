import { memo, useId, useRef } from 'react';

import {
  activeSceneMatrix,
  applyMatrix,
  computeFlatOcclusion,
  decomposeSceneMatrix,
  DEFAULT_OCCLUSION_MODE,
  fitFrameKey,
  fitLabelAnchor,
  fitLabelCenterX,
  fitLabelCenterY,
  fitViewBox,
  flatContentBounds,
  LABEL_EDGE_PAD,
  LABEL_LINE_HEIGHT_RATIO,
  layoutLabels,
  primitiveBounds,
  primitiveWorldBounds,
  roundLabelMetric,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  SKEW_MATRIX,
  skewContentBounds,
  skewLabelScale,
  skewViewBox,
  textureBaseFillUrl,
  unionFitBounds,
  viewBoxToFrame,
  wrapLabelText,
  type LabelRequest,
  type OcclusionFrame,
  type OcclusionMode,
  type SceneFitMode,
  type SceneRenderModel,
  type SceneRenderToken,
  type TokenMotionSource,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import {
  FlatLabel,
  FlatLabelLeader,
  type FlatLabelBase,
  type FlatLabelEntry,
} from './scene-flat-labels';
import { ShapePrimitive } from './scene-svg-shapes';
import { SceneTextureDefs } from './scene-texture-defs';
import {
  TokenGhost,
  TokenGlyph,
  tokenObstacleBox,
  tokenRadius,
} from './scene-token-layer';
import { TokenMotionRunner } from './scene-token-motion';
import {
  SceneTransformOverlay,
  type SceneTransformOverlaySpec,
} from './scene-transform-overlay';
import { useSceneFitFrame } from './use-fit-view';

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
 * Перекрытия: токены рисуются по базе (`y+size`, затем `x+size/2`, id);
 * focused (выделение ∪ hover) поднимается наверх и тушит перекрывающих его
 * передних; в tactical задний перекрытый токен получает призрака поверх
 * токенов; подписи живут отдельным верхним слоем и разводятся выносками.
 */

const CELL = SCENE_CELL_PX;
const ZONE_LABEL_FONT = CELL * 0.24;
/** Базовый кегль подписей токенов: редактор, превью, локации, GM-RUN. */
const TOKEN_LABEL_FONT = CELL * 0.26;
/**
 * На ТВ имя токена — не меньше 12 px в 1920-раскладке. 0.32 клетки при
 * масштабе кадра Bridge ~1.04 дают ~13.4 px; 0.26 — 10.9 px. Включается
 * только на экране игроков (`tvTokenLabels`), чтобы не менять подписи в
 * редакторе, превью, локациях и GM-RUN; в skew кегль дополнительно
 * компенсируется шириной изометрического кадра (`skewLabelScale`), иначе тот
 * же кегль на экране мельче.
 */
const TV_TOKEN_LABEL_FONT = CELL * 0.32;

/**
 * Базовая линия подписи токена: по умолчанию под кружком, но у нижнего края
 * карты она уходила за viewBox — там подпись переносится над токеном.
 * `lineCount` учитывает перенос: над токеном блок из нескольких строк
 * поднимается целиком, чтобы не наезжать на кружок; у нижнего края блок
 * должен поместиться в кадр.
 */
function tokenLabelY(
  centerY: number,
  radius: number,
  frameHeight: number,
  fontSize: number,
  lineCount = 1,
): number {
  const lineHeight = fontSize * LABEL_LINE_HEIGHT_RATIO;
  // Над первой базовой линией — 0.95 кегля, ниже последней — 0.3 кегля.
  const blockAbove = fontSize * 0.95;
  const blockBelow = (lineCount - 1) * lineHeight + fontSize * 0.3;
  const below = centerY + radius + CELL * 0.3;
  if (below + blockBelow + LABEL_EDGE_PAD <= frameHeight) return below;
  // Блок над токеном: его нижний край остаётся выше кружка.
  const above = centerY - radius - blockBelow - CELL * 0.1;
  if (above - blockAbove >= LABEL_EDGE_PAD) return above;
  // Кадр слишком тесен для блока целиком: прижимаем, насколько возможно
  // (раскладка сама сдвинет подпись, если она всё равно не влезет).
  const minY = LABEL_EDGE_PAD + blockAbove;
  const maxY = frameHeight - LABEL_EDGE_PAD - blockBelow;
  if (minY <= maxY) return Math.min(Math.max(below, minY), maxY);
  return frameHeight / 2;
}

/**
 * Все подписи плоской карты: метки, подписи зон и подписи токенов. Сначала
 * считаются базовые позиции (с прижатием к краям карты), затем общая
 * раскладка `layoutLabels`: перенос до 2 строк (метки — до 3), усечение
 * «…» без уменьшения кегля, приоритеты focused → токены → зоны/метки →
 * стены/двери, вертикальная и 2D-разводка. Кадр — тот же, что у viewBox.
 */
function buildFlatLabels({
  scene,
  orderedTokens,
  focusedTokenIds,
  frame,
  paper,
  tokenLabelFont,
}: {
  scene: SceneRenderModel;
  orderedTokens: SceneRenderToken[];
  focusedTokenIds: readonly string[];
  /**
   * Кадр подписей в мировых пикселях. У полной сетки это `0…width/height`
   * (расчёты полной сетки байт-в-байт), у авто-кадра — новый viewBox или
   * плоский кадр контента для скоса: подписи прижимаются и разводятся внутри
   * него, а не внутри старой сетки, иначе уехали бы за край кадра.
   */
  frame: OcclusionFrame;
  /**
   * Сцена на бумаге: золотые подписи зон и меток без обводки дают на
   * `paperBase` 1.65–1.95:1, поэтому им, как и подписям токенов, нужна
   * тёмная обводка (и тёмные выноски). На тёмном камне разметка обычная.
   */
  paper: boolean;
  /** Кегль подписей токенов: в skew больше, чтобы на экране совпадал с flat. */
  tokenLabelFont: number;
}): FlatLabelEntry[] {
  const { minX, minY, maxX, maxY } = frame;
  const frameWidth = maxX - minX;
  const frameHeight = maxY - minY;
  const maxLabelWidth = Math.max(0, frameWidth - LABEL_EDGE_PAD * 2);
  const focused = new Set(focusedTokenIds);
  const bases: FlatLabelBase[] = [];
  const requests: LabelRequest[] = [];
  const push = (base: FlatLabelBase, request: LabelRequest) => {
    bases.push(base);
    requests.push(request);
  };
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
        // Прижатие считается в локальных координатах кадра (0…frameWidth),
        // поэтому мировой AABB и якорь сдвигаются на начало кадра.
        const placed = fitLabelAnchor(
          {
            x: bounds.x - minX / CELL,
            y: bounds.y - minY / CELL,
            w: bounds.w,
            h: bounds.h,
          },
          { x: anchor.x - minX / CELL, y: anchor.y - minY / CELL },
          frameWidth,
          frameHeight,
        );
        const parts = decomposeSceneMatrix(matrix);
        const scaleY = Math.abs(parts.scaleY);
        const key = `label-${primitive.id}`;
        push(
          {
            key,
            kind: 'label',
            primitiveId: primitive.id,
            fontWeight: 700,
            fill: SCENE_PALETTE.markerLabel,
            opacity: primitive.opacity,
            paper,
            transform: {
              angle: parts.angle,
              scaleX: parts.scaleX,
              scaleY,
            },
          },
          {
            key,
            text: primitive.text,
            kind: 'label',
            priority: 2,
            x: placed.x * CELL + minX,
            y: placed.y * CELL + minY,
            fontSize: roundLabelMetric(fontSize * scaleY),
            letterSpacing: roundLabelMetric(letterSpacing * scaleY),
            boxWidth: bounds.w * CELL,
            boxHeight: bounds.h * CELL,
            baseline: 'middle',
          },
        );
        continue;
      }
      const key = `label-${primitive.id}`;
      push(
        {
          key,
          kind: 'label',
          primitiveId: primitive.id,
          fontWeight: 700,
          fill: SCENE_PALETTE.markerLabel,
          opacity: primitive.opacity,
          paper,
        },
        {
          key,
          text: primitive.text,
          kind: 'label',
          priority: 2,
          x:
            minX +
            fitLabelCenterX(
              primitive.x * CELL - minX,
              frameWidth,
              primitive.text,
              fontSize,
              letterSpacing,
            ),
          y:
            minY +
            fitLabelCenterY(primitive.y * CELL - minY, frameHeight, fontSize),
          fontSize,
          letterSpacing,
          baseline: 'middle',
        },
      );
      continue;
    }
    if (!primitive.label) continue;
    const bounds = primitiveBounds(primitive);
    const key = `zone-${primitive.id}`;
    const wallLike = primitive.role === 'wall' || primitive.role === 'door';
    push(
      {
        key,
        kind: 'zone',
        primitiveId: primitive.id,
        fontWeight: 600,
        fill: SCENE_PALETTE.zoneLabel,
        paper,
      },
      {
        key,
        text: primitive.label,
        kind:
          primitive.role === 'wall'
            ? 'wall'
            : primitive.role === 'door'
              ? 'door'
              : 'zone',
        priority: wallLike ? 3 : 2,
        x:
          minX +
          fitLabelCenterX(
            (bounds.x + bounds.w / 2) * CELL - minX,
            frameWidth,
            primitive.label,
            ZONE_LABEL_FONT,
          ),
        y:
          minY +
          fitLabelCenterY(
            (bounds.y + bounds.h / 2) * CELL - minY,
            frameHeight,
            ZONE_LABEL_FONT,
          ),
        fontSize: ZONE_LABEL_FONT,
        baseline: 'middle',
      },
    );
  }
  for (const token of orderedTokens) {
    const radius = tokenRadius(token.size);
    const cx = (token.x + token.size / 2) * CELL;
    const cy = (token.y + token.size / 2) * CELL;
    const key = `token-label-${token.id}`;
    // Число строк нужно для переноса подписи над токеном у нижнего края.
    const lineCount = wrapLabelText(
      token.label,
      tokenLabelFont,
      0,
      maxLabelWidth,
      2,
    ).lines.length;
    push(
      {
        key,
        kind: 'token',
        token,
        fontWeight: 600,
        fill: SCENE_PALETTE.tokenLabel,
        opacity: token.opacity,
        paper,
      },
      {
        key,
        text: token.label,
        kind: 'token',
        priority: focused.has(token.id) ? 0 : 1,
        x:
          minX +
          fitLabelCenterX(cx - minX, frameWidth, token.label, tokenLabelFont),
        y:
          minY +
          tokenLabelY(
            cy - minY,
            radius,
            frameHeight,
            tokenLabelFont,
            lineCount,
          ),
        fontSize: tokenLabelFont,
        baseline: 'alphabetic',
      },
    );
  }
  // Подписи зон/меток обходят токены (клетку и кольца), но не свои подписи:
  // «Gallery wall» на paper-сцене наезжала на токен GW и кольцо HP.
  const placements = layoutLabels(requests, {
    mode: 'flat',
    frame,
    obstacles: orderedTokens.map(tokenObstacleBox),
  });
  return bases.map((base, index) => ({
    ...base,
    placement: placements[index],
  }));
}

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
   * множественное/смешанное выделение) рисуется обычная пунктирная рамка. Вне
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
  /**
   * Режим кадра: `grid` (дефолт) — полный viewBox; `content` —
   * авто-кадр по занятому месту (фигуры/подписи/токены + маржа). Гибрид:
   * статика задаёт базу, токены расширяют кадр и не сжимают его до смены
   * сцены/статики.
   */
  fit?: SceneFitMode;
  /** Аспект контейнера для вписывания кадра (ТВ — 4/3); без него — по контенту. */
  fitAspect?: number;
  /**
   * ТВ-подписи токенов: кегль 0.32 клетки вместо 0.26 и skew-компенсация,
   * чтобы имя токена на экране игроков было не меньше 12 px. Проп передаёт
   * только `display-screen`; редактор, превью, локации и GM-RUN остаются на
   * базовом кегле.
   */
  tvTokenLabels?: boolean;
  /**
   * Источник движения токенов: передаёт только `/display`. Без него DOM и
   * вычисления рендерера прежние, а анимация идёт подпиской, не повторным
   * рендером и не пересчётом кадра.
   */
  tokenMotion?: TokenMotionSource | null;
  className?: string;
}

/**
 * Кадр для подписей скоса при авто-кадре. Подписи рисуются в нескошенных
 * координатах и наклоняются вместе с группой, поэтому им нужен плоский кадр
 * контента, а не спроецированный viewBox. Проекция плоского кадра с маржой
 * 46 px ложится внутрь спроецированного кадра с той же маржой, так что
 * подписи не выходят за край; пустой контент — полная сетка.
 */
function skewLabelFrame(
  scene: SceneRenderModel,
  tokenLabelFont: number,
): OcclusionFrame {
  const flat = flatContentBounds(scene, { tokenLabelFont });
  const flatViewBox = fitViewBox({
    bounds: unionFitBounds(flat.static, flat.dynamic),
  });
  return flatViewBox
    ? viewBoxToFrame(flatViewBox)
    : {
        minX: 0,
        minY: 0,
        maxX: scene.grid.cols * CELL,
        maxY: scene.grid.rows * CELL,
      };
}

/** Ширина/высота кадра подписей в единицах viewBox. */
function frameSize(frame: OcclusionFrame): { width: number; height: number } {
  return {
    width: frame.maxX - frame.minX,
    height: frame.maxY - frame.minY,
  };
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
  fit,
  fitAspect,
  tvTokenLabels = false,
  tokenMotion,
  className,
}: SceneSvgProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const width = scene.grid.cols * CELL;
  const height = scene.grid.rows * CELL;
  const isSkew = view === 'skew';
  const fitContent = fit === 'content';
  // Content-bounds считаются только в режиме авто-кадра: дефолтный рендер
  // идёт без них и остаётся байт-в-байт тем же.
  // Базовый кегль подписей токенов: на экране игроков — ТВ-кегль, в
  // остальных поверхностях — 0.26 клетки, чтобы не менять их эталоны.
  const tokenLabelBase = tvTokenLabels ? TV_TOKEN_LABEL_FONT : TOKEN_LABEL_FONT;
  const content = fitContent
    ? isSkew
      ? skewContentBounds(scene, { tokenLabelFont: tokenLabelBase })
      : flatContentBounds(scene, { tokenLabelFont: tokenLabelBase })
    : null;
  const fitFrame = useSceneFitFrame(
    fitFrameKey(scene.id, content?.static ?? null, view),
    content?.static ?? null,
    content?.dynamic ?? null,
    { fit, fitAspect },
  );
  // id паттерна сетки уникален для каждого экземпляра: одну сцену могут
  // рисовать одновременно канвас и превью/вьюер, а дубли id в DOM ломают
  // ссылку url(#…) и валидность разметки. scene.id оставляем для отладки.
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/gu, '');
  const sceneKey = scene.id.replace(/[^a-zA-Z0-9_-]/gu, '');
  const gridId = `scene-grid-${sceneKey}-${instanceId}`;
  // Префикс паттернов фактуры уникален для экземпляра по той же причине, что
  // и id сетки: канвас и превью одной сцены не должны делить id в DOM.
  const texturePrefix = `scene-tex-${sceneKey}-${instanceId}`;
  const isPaper = scene.background === 'paper';
  const baseFill =
    textureBaseFillUrl(
      scene.texture,
      texturePrefix,
      scene.background,
      'flat',
    ) ??
    (scene.background === 'none'
      ? 'transparent'
      : isPaper
        ? SCENE_PALETTE.paperBase
        : SCENE_PALETTE.mapBase);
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
  const fullViewBox = isSkew
    ? skewViewBox(width, height, CELL * 0.7)
    : `0 0 ${width} ${height}`;
  // Явный `cropViewBox` (булево превью) сильнее авто-кадра: он показывает
  // только изменяемый элемент. Пустой контент в режиме `content` падает
  // обратно на полную сетку.
  const fittedViewBox =
    fitContent && !cropViewBox && fitFrame
      ? fitViewBox({ bounds: fitFrame, fitAspect })
      : null;
  const viewBox = cropViewBox ?? fittedViewBox ?? fullViewBox;
  const labelFrame: OcclusionFrame =
    fitContent && !cropViewBox
      ? isSkew
        ? skewLabelFrame(scene, tokenLabelBase)
        : viewBoxToFrame(viewBox)
      : { minX: 0, minY: 0, maxX: width, maxY: height };
  // В skew кадр — изометрический AABB: он шире плоского, и тот же кегль на
  // экране мельче. Компенсируем кегль подписей токенов по фактическим кадрам,
  // чтобы на ТВ они были не меньше flat; зоны/метки не трогаем.
  const tokenLabelFont =
    tvTokenLabels && isSkew && !cropViewBox
      ? roundLabelMetric(
          tokenLabelBase *
            skewLabelScale(
              frameSize(labelFrame),
              frameSize(viewBoxToFrame(viewBox)),
              fitContent ? fitAspect : undefined,
            ),
        )
      : tokenLabelBase;
  const flatLabels = buildFlatLabels({
    scene,
    orderedTokens,
    focusedTokenIds: occlusion.focusedTokenIds,
    frame: labelFrame,
    paper: isPaper,
    tokenLabelFont,
  });
  const shapePrimitives = scene.primitives.filter(
    (primitive) => primitive.kind !== 'label',
  );
  // Рентген выключен (cinematic): стена — преграда и на плоской/скошенной
  // карте тоже. Не-стены рисуются как обычно, стены — отдельным слоем поверх
  // обычных токенов (focused остаётся выше, если он передан). При включённом
  // рентгене порядок обычный: токены поверх стен.
  const wallsOverTokens = occlusionMode === 'cinematic';
  const isWallShape = (primitive: (typeof shapePrimitives)[number]) =>
    primitive.role === 'wall';
  const basePrimitives = wallsOverTokens
    ? shapePrimitives.filter((primitive) => !isWallShape(primitive))
    : shapePrimitives;
  const overlayWalls = wallsOverTokens
    ? shapePrimitives.filter(isWallShape)
    : [];
  const renderShape = (primitive: (typeof shapePrimitives)[number]) => (
    <g
      key={primitive.id}
      data-primitive-id={primitive.id}
      data-primitive-kind={primitive.kind}
    >
      <ShapePrimitive
        primitive={primitive}
        texture={scene.texture}
        texturePrefix={texturePrefix}
      />
    </g>
  );
  // Цель оверлея получает ориентированную рамку/ручки вместо
  // `primitive-selection`; остальные выбранные (мультивыделение, read-only)
  // сохраняют пунктирный прямоугольник.
  const overlayIds = new Set(transformOverlay?.ids ?? []);

  return (
    <svg
      ref={svgRef}
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="display-scene"
      data-view={view}
      data-fit={fitContent ? 'content' : undefined}
      data-texture={scene.texture}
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
        <SceneTextureDefs
          texture={scene.texture}
          prefix={texturePrefix}
          background={scene.background}
          renderer="flat"
        />
      </defs>
      <g transform={isSkew ? SKEW_MATRIX : undefined}>
        <rect width={width} height={height} fill={baseFill} />
        <rect width={width} height={height} fill={`url(#${gridId})`} />
        {basePrimitives.map(renderShape)}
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
        {overlayWalls.length > 0 ? (
          <g data-layer="wall-overlay">{overlayWalls.map(renderShape)}</g>
        ) : null}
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
              <FlatLabelLeader key={`leader-${entry.key}`} entry={entry} />
            ))}
          {flatLabels.map((entry) => (
            <FlatLabel key={entry.key} entry={entry} />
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
      {tokenMotion ? (
        <TokenMotionRunner
          source={tokenMotion}
          svgRef={svgRef}
          tokens={scene.tokens}
          mode="flat"
        />
      ) : null}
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
