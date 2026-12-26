import type { ReactNode } from 'react';

import {
  dioramaPrimitiveContours,
  dioramaPrimitivePoints,
  paintFor,
  pathSurfaceLayers,
  surfaceStyle,
  textureFillUrl,
  textureRoleSurface,
  type DioramaContour,
  type DioramaPoint,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneShapePrimitive,
  type SceneTexture,
  type SurfaceStyle,
} from '@/lib/scene';

/**
 * ─── LANDMARK: DIORAMA GROUND ──────────────────────────────────────────────
 * Пол и зоны диорамы: плоские примитивы и кривые (`arc`/`path`) в проекции.
 * Вынесено из `diorama-svg.tsx`, чтобы рендер диорамы не рос сверх бюджета,
 * а подмена заливки на фактуру жила рядом с правилами ролей.
 *
 * Правила ролей общие с плоской картой (`surfaceStyle`): `door`/`hazard`
 * пунктирны, `decor` обводится своим цветом, `wall` сюда не попадает — все
 * wall-фигуры экструдируются. У `path` смешанные контуры рисуются двумя
 * элементами (замкнутые — заливка/дырки evenodd, открытые — линии), поэтому
 * фактура подменяет только fill у слоя с заливкой.
 */

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function pointString(points: DioramaPoint[]): string {
  return points.map((point) => `${round(point.x)},${round(point.y)}`).join(' ');
}

/** `d` грани стены: внешний контур и дырки (evenodd) в мировых проекциях. */
export function facePathD(
  points: readonly DioramaPoint[],
  holes: readonly (readonly DioramaPoint[])[] = [],
): string {
  return [points, ...holes].map((ring) => pathString(ring, true)).join(' ');
}

function pathString(points: readonly DioramaPoint[], close: boolean): string {
  const commands = points.map(
    (point, index) =>
      `${index === 0 ? 'M' : 'L'} ${round(point.x)} ${round(point.y)}`,
  );
  return `${commands.join(' ')}${close ? ' Z' : ''}`;
}

/**
 * Заливка роли: при включённой фактуре — `url(#…-tex-<surface>)`, иначе цвет
 * из `surfaceStyle`. `door` (`textureRoleSurface` → null) и линии с
 * `fill: 'none'` остаются как есть; плоского штриха стен в диораме нет —
 * все wall-фигуры экструдируются в грани, поэтому `wall` сюда не попадает.
 */
function roleFill(
  style: SurfaceStyle,
  role: ScenePrimitiveRole,
  texture: SceneTexture,
  texturePrefix: string,
): string {
  if (style.fill === 'none' || texture === 'off') return style.fill;
  const surface = textureRoleSurface(role);
  if (surface === null || surface === 'wall') return style.fill;
  return textureFillUrl(texturePrefix, surface);
}

/** `d` по контурам диорамы: замкнутые закрываются `Z`, открытые — нет. */
function contourPathD(contours: readonly DioramaContour[]): string {
  return contours
    .map((contour) => pathString(contour.points, contour.closed))
    .join(' ');
}

/**
 * Кривые на полу диорамы. Открытая `arc` — линия по сэмплам, замкнутая —
 * полигон (хорда получается замыканием); `path`: замкнутые контуры —
 * заливка/дырки evenodd, открытые — линии. Смешанный не-wall/door путь
 * рисуется двумя элементами, чтобы заливка не задела открытые подпути.
 */
function CurveGroundPrimitive({
  primitive,
  texture,
  texturePrefix,
}: {
  primitive: SceneArcPrimitive | ScenePathPrimitive;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  const contours = dioramaPrimitiveContours(primitive);
  const paintLayer = (style: SurfaceStyle) =>
    paintFor(
      style,
      primitive.opacity,
      roleFill(style, primitive.role, texture, texturePrefix),
    );
  let shape: ReactNode;
  if (primitive.kind === 'arc') {
    const points = pointString(contours[0]?.points ?? []);
    const paint = paintLayer(surfaceStyle(primitive));
    shape = primitive.closed ? (
      <polygon points={points} {...paint} />
    ) : (
      <polyline points={points} {...paint} />
    );
  } else {
    const layers = pathSurfaceLayers(primitive);
    if (layers.whole) {
      shape = (
        <path
          d={contourPathD(contours)}
          fillRule="evenodd"
          {...paintLayer(layers.whole)}
        />
      );
    } else {
      shape = (
        <>
          {layers.closed ? (
            <path
              d={contourPathD(contours.filter((contour) => contour.closed))}
              fillRule="evenodd"
              {...paintLayer(layers.closed)}
            />
          ) : null}
          {layers.open ? (
            <path
              d={contourPathD(contours.filter((contour) => !contour.closed))}
              {...paintLayer(layers.open)}
            />
          ) : null}
        </>
      );
    }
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

export function isGroundPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  // `label` — верхний слой; любая wall-фигура — экструзия в objects.
  return primitive.kind !== 'label' && primitive.role !== 'wall';
}

export function GroundPrimitive({
  primitive,
  texture,
  texturePrefix,
}: {
  primitive: SceneShapePrimitive;
  texture: SceneTexture;
  texturePrefix: string;
}) {
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return (
      <CurveGroundPrimitive
        primitive={primitive}
        texture={texture}
        texturePrefix={texturePrefix}
      />
    );
  }
  // Те же правила ролей, что у плоской карты (`surfaceStyle`): door/hazard
  // пунктирны, decor обводится своим цветом. Wall сюда не попадает: все
  // wall-фигуры экструдируются, поэтому их dash не рисуется.
  const style = surfaceStyle(primitive);
  const paint = paintFor(
    style,
    primitive.opacity,
    roleFill(style, primitive.role, texture, texturePrefix),
  );
  const points = dioramaPrimitivePoints(primitive);

  let shape: ReactNode;
  if (primitive.kind === 'polyline') {
    shape = <polyline points={pointString(points)} {...paint} />;
  } else if (primitive.kind === 'polygon' && primitive.holes?.length) {
    // Кольца берутся из мировых контуров: у полигона с матрицей дырки тоже
    // трансформированы, а без матрицы это прежние outer+holes в проекции.
    const d = dioramaPrimitiveContours(primitive)
      .map((contour) => pathString(contour.points, true))
      .join(' ');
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
