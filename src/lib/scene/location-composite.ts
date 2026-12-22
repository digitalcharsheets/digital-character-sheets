import {
  SCENE_SCHEMA_VERSION,
  type SceneBackground,
  type SceneGridUnit,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from './model';
import { translatePrimitive } from './ops/edit';

/**
 * ─── LANDMARK: LOCATION COMPOSITE ─────────────────────────────────────────
 * Композитная карта локации: сцены-мозаики переводятся в один производный
 * `SceneRecord` на холсте локации, чтобы рисовать её тем же `SceneSvg`/
 * `SceneCanvas`, что и сцену. Примитивы каждой сцены сдвигаются на её
 * позицию (`translatePrimitive` умеет и матричные фигуры), id и группы
 * префиксуются id сцены, чтобы не столкнуться на общем холсте; подписи
 * сцен добавляются как метки.
 *
 * Токены попадают в запись только у мастера (`includeTokens`): игроку
 * локация отдаётся без них, а скрытые токены мастера остаются скрытыми.
 * Порталы/инициатива в композит не входят — это не содержимое карты.
 */
export interface CompositeLocationScene {
  id: string;
  name: string;
  x: number;
  y: number;
  grid: { cols: number; rows: number; unit: SceneGridUnit; size: number };
  background: SceneBackground;
  texture: SceneRecord['texture'];
  primitives: ScenePrimitive[];
  /** Только для ГМ-карты; игроку не передаётся. */
  tokens?: SceneToken[];
}

export interface CompositeLocationInput {
  id: string;
  name: string;
  cols: number;
  rows: number;
  grid: { unit: SceneGridUnit; size: number };
  background: SceneBackground;
  scenes: readonly CompositeLocationScene[];
}

function prefixId(sceneId: string, id: string): string {
  return `${sceneId}-${id}`;
}

export function buildLocationCompositeRecord(
  location: CompositeLocationInput,
  options: { includeTokens?: boolean } = {},
): SceneRecord {
  const includeTokens = options.includeTokens !== false;
  const primitives: ScenePrimitive[] = [];
  const tokens: SceneToken[] = [];
  for (const scene of location.scenes) {
    for (const primitive of scene.primitives) {
      const moved = translatePrimitive(primitive, scene.x, scene.y);
      primitives.push({
        ...moved,
        id: prefixId(scene.id, primitive.id),
        ...(moved.groupId === undefined
          ? {}
          : { groupId: prefixId(scene.id, moved.groupId) }),
      } as ScenePrimitive);
    }
    // Имя сцены на общем холсте: иначе на композитной карте не понять, где
    // какая сцена (тайлы-заголовки у `LocationMap` сюда не переносятся).
    primitives.push({
      id: prefixId(scene.id, 'scene-name'),
      kind: 'label',
      x: scene.x + 1,
      y: scene.y + 1.5,
      text: scene.name,
      opacity: 0.9,
      size: 0.9,
    });
    if (includeTokens) {
      for (const token of scene.tokens ?? []) {
        tokens.push({
          ...token,
          id: prefixId(scene.id, token.id),
          x: token.x + scene.x,
          y: token.y + scene.y,
          ...(token.groupId === undefined
            ? {}
            : { groupId: prefixId(scene.id, token.groupId) }),
        });
      }
    }
  }
  return {
    v: SCENE_SCHEMA_VERSION,
    id: `loc-${location.id}`,
    name: location.name,
    grid: {
      cols: location.cols,
      rows: location.rows,
      unit: location.grid.unit,
      size: location.grid.size,
    },
    background: location.background,
    texture: 'off',
    primitives,
    tokens,
    visibleToPlayers: false,
    rev: 1,
    createdAt: '',
    updatedAt: '',
  };
}
