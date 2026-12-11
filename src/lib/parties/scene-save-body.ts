import type { SceneRecord } from './scene-types';

/** Тело PATCH сцены: все поля, которые редактор сохраняет целиком. */
export interface SceneSaveBody {
  name: string;
  grid: SceneRecord['grid'];
  background: SceneRecord['background'];
  primitives: SceneRecord['primitives'];
  tokens: SceneRecord['tokens'];
  visibleToPlayers: boolean;
  folder?: string;
  initiative?: SceneRecord['initiative'];
}

/**
 * Почему отдельный модуль: инициатива однажды не попала в тело сохранения
 * (тумблер менял черновик, а PATCH её не отправлял), и ТВ «не включался».
 * Чистая функция с unit-тестом держит контракт сохранения явным.
 */
export function sceneSaveBody(scene: SceneRecord): SceneSaveBody {
  return {
    name: scene.name,
    grid: scene.grid,
    background: scene.background,
    primitives: scene.primitives,
    // Страховка для старых черновиков: memberId допустим только у PC,
    // иначе сервер отклоняет весь PATCH. Инспектор уже не пишет его NPC/врагам.
    tokens: scene.tokens.map((token) => {
      if (token.kind === 'pc' || token.memberId === undefined) return token;
      const { memberId: _unused, ...rest } = token;
      return rest;
    }),
    visibleToPlayers: scene.visibleToPlayers,
    ...(scene.folder === undefined ? {} : { folder: scene.folder }),
    ...(scene.initiative === undefined ? {} : { initiative: scene.initiative }),
  };
}
