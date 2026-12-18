import {
  activeSceneMatrix,
  arcPrimitiveToSvgD,
  contoursToSvgD,
  paintFor,
  pathPrimitiveToSvgD,
  pathSurfaceLayers,
  pathToSvgD,
  SCENE_CELL_PX,
  surfaceStyle,
  textureFillUrl,
  textureRoleSurface,
  toWorldContours,
  type ScenePrimitive,
  type SceneShapePrimitive,
  type SceneTexture,
  type SurfacePaint,
  type SurfaceStyle,
  type TextureRoleSurface,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SVG SHAPES ───────────────────────────────────────────
 * Геометрия фигур плоской карты: локальные (`Kind` без матрицы), мировые
 * (`matrix` рисуется путём в мировых координатах) и кривые v7. Вынесено из
 * `scene-svg.tsx`, чтобы рендерер не рос и фактуры подключались в одном месте.
 *
 * Фактура только подменяет `fill` на `url(#…-tex-…)`; `surfaceStyle` остаётся
 * источником stroke/dash/width/opacity. Паттерн заливает лишь замкнутые
 * области: открытая стена/полилиния и `door` остаются контуром. Для `path`
 * со смешанными контурами замкнутый слой получает паттерн, открытый — только
 * обводку. У фигур с `matrix` путь уже в мировых координатах, поэтому паттерн
 * привязан к сетке мира и не поворачивается вместе с фигурой.
 */

const CELL = SCENE_CELL_PX;

function toPoints(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x * CELL},${point.y * CELL}`).join(' ');
}

function isTextured(texture: SceneTexture): boolean {
  return texture === 'soft' || texture === 'strong';
}

/** Поверхность паттерна для слоя: только замкнутые фигуры и не `door`. */
function texturedSurface(
  primitive: SceneShapePrimitive,
  closed: boolean,
  texture: SceneTexture,
): TextureRoleSurface | null {
  if (!isTextured(texture) || !closed) return null;
  return textureRoleSurface(primitive.role);
}

/**
 * `paintFor` с подменой заливки на паттерн. При `off` возвращает тот же
 * набор атрибутов, что и v8, — разметка `off` не меняется.
 */
function texturedPaint(
  primitive: SceneShapePrimitive,
  style: SurfaceStyle,
  closed: boolean,
  texture: SceneTexture,
  texturePrefix: string,
): SurfacePaint {
  const surface = texturedSurface(primitive, closed, texture);
  return paintFor(
    style,
    primitive.opacity,
    surface === null ? undefined : textureFillUrl(texturePrefix, surface),
  );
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
  texture,
  texturePrefix,
}: {
  primitive: SceneShapePrimitive;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  const contours = toWorldContours(primitive);
  if (primitive.kind === 'path') {
    const layers = pathSurfaceLayers(primitive);
    const hasClosed = contours.some((contour) => contour.closed);
    const hasOpen = contours.some((contour) => !contour.closed);
    if (layers.whole) {
      // Смешанная стена: в `off` это один stroke-only путь, а с фактурой
      // замкнутые контуры получают штрих-заливку, открытые — только обводку.
      if (
        isTextured(texture) &&
        primitive.role === 'wall' &&
        hasClosed &&
        hasOpen
      ) {
        const closed = contours.filter((contour) => contour.closed);
        const open = contours.filter((contour) => !contour.closed);
        return (
          <>
            <path
              d={contoursToSvgD(closed, CELL)}
              fillRule="evenodd"
              {...texturedPaint(
                primitive,
                layers.whole,
                true,
                texture,
                texturePrefix,
              )}
            />
            <path
              d={contoursToSvgD(open, CELL)}
              {...paintFor(layers.whole, primitive.opacity)}
            />
          </>
        );
      }
      return (
        <path
          d={contoursToSvgD(contours, CELL)}
          fillRule="evenodd"
          {...texturedPaint(
            primitive,
            layers.whole,
            hasClosed,
            texture,
            texturePrefix,
          )}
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
            {...texturedPaint(
              primitive,
              layers.closed,
              true,
              texture,
              texturePrefix,
            )}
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
  const closed =
    primitive.kind === 'arc' ? primitive.closed : primitive.kind !== 'polyline';
  return (
    <path
      d={contoursToSvgD(contours, CELL)}
      fillRule="evenodd"
      {...texturedPaint(
        primitive,
        surfaceStyle(primitive),
        closed,
        texture,
        texturePrefix,
      )}
    />
  );
}

export function ShapePrimitive({
  primitive,
  texture,
  texturePrefix,
}: {
  primitive: ScenePrimitive;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  if (primitive.kind === 'label') return null;
  if (activeSceneMatrix(primitive)) {
    return (
      <WorldShapePrimitive
        primitive={primitive}
        texture={texture}
        texturePrefix={texturePrefix}
      />
    );
  }

  if (primitive.kind === 'arc') {
    // Дуга — честная SVG-`A` без ломаной: при скосе аффинный образ эллипса
    // остаётся эллипсом, поэтому внешняя матрица дугу не портит.
    return (
      <path
        d={arcPrimitiveToSvgD(primitive)}
        fillRule="evenodd"
        {...texturedPaint(
          primitive,
          surfaceStyle(primitive),
          primitive.closed,
          texture,
          texturePrefix,
        )}
      />
    );
  }

  if (primitive.kind === 'path') {
    // Замкнутые контуры — заливка/дырки (evenodd), открытые — линии.
    // Смешанный путь рисуется двумя элементами: одним `<path>` заливка
    // задела бы открытые подпути мнимой замыкающей хордой.
    const layers = pathSurfaceLayers(primitive);
    const hasClosed = primitive.contours.some((contour) => contour.closed);
    const hasOpen = primitive.contours.some((contour) => !contour.closed);
    if (layers.whole) {
      // Смешанная стена: в `off` один stroke-only путь; с фактурой замкнутые
      // контуры получают штрих-заливку, открытые — только обводку.
      if (
        isTextured(texture) &&
        primitive.role === 'wall' &&
        hasClosed &&
        hasOpen
      ) {
        return (
          <>
            <path
              d={pathPrimitiveToSvgD(primitive, 'closed')}
              fillRule="evenodd"
              {...texturedPaint(
                primitive,
                layers.whole,
                true,
                texture,
                texturePrefix,
              )}
            />
            <path
              d={pathPrimitiveToSvgD(primitive, 'open')}
              {...paintFor(layers.whole, primitive.opacity)}
            />
          </>
        );
      }
      return (
        <path
          d={pathToSvgD(primitive)}
          fillRule="evenodd"
          {...texturedPaint(
            primitive,
            layers.whole,
            hasClosed,
            texture,
            texturePrefix,
          )}
        />
      );
    }
    return (
      <>
        {layers.closed ? (
          <path
            d={pathPrimitiveToSvgD(primitive, 'closed')}
            fillRule="evenodd"
            {...texturedPaint(
              primitive,
              layers.closed,
              true,
              texture,
              texturePrefix,
            )}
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
  const paint = texturedPaint(
    primitive,
    surfaceStyle(primitive),
    primitive.kind !== 'polyline',
    texture,
    texturePrefix,
  );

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
