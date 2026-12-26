import {
  SCENE_PALETTE,
  shadeHex,
  textureFillUrl,
  wallFaceBaseColor,
  wallFacePatternSurface,
  type DioramaWallDashEdge,
  type DioramaWallObject,
  type SceneTexture,
} from '@/lib/scene';

import { facePathD, pointString, round } from './diorama-ground';

/**
 * Кромка пунктирной стены: светлее верхней грани (`wallEdge`), иначе штрих
 * сливается с заливкой top-грани, но остаётся в семье цветов стены.
 */
const WALL_DASH_COLOR = shadeHex(SCENE_PALETTE.wallEdge, 1.8);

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

export function WallObject({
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
      {wall.faces.map((face, index) => {
        const key = `${wall.id}-${face.kind}-${index}`;
        const fill =
          texture === 'off'
            ? wallFaceBaseColor(face.kind)
            : textureFillUrl(texturePrefix, wallFacePatternSurface(face.kind));
        return face.holes?.length ? (
          <path
            key={key}
            data-wall-face={face.kind}
            d={facePathD(face.points, face.holes)}
            fillRule="evenodd"
            fill={fill}
          />
        ) : (
          <polygon
            key={key}
            data-wall-face={face.kind}
            points={pointString(face.points)}
            fill={fill}
          />
        );
      })}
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
