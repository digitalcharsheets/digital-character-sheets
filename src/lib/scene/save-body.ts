import { formatIfMatch } from '@/lib/storage/shared';

import type { SceneRecord } from './model';

/**
 * Заголовок PATCH сцены, помечающий сохранение ведения: такой кадр не
 * обновляет `<scene>.json.bak`, но не отменяет валидацию, права, `If-Match`
 * или квоту. Без заголовка сцена пишется как авторская, с `.bak`.
 */
export const SCENE_SAVE_HEADER = 'X-DCS-Scene-Save';
export const SCENE_SAVE_RUNTIME = 'runtime';

export function isRuntimeSceneSave(value: string | null | undefined): boolean {
  return value?.trim().toLowerCase() === SCENE_SAVE_RUNTIME;
}

/** Тело PATCH сцены: все поля, которые редактор сохраняет целиком. */
export interface SceneSaveBody {
  name: string;
  grid: SceneRecord['grid'];
  background: SceneRecord['background'];
  /** Фактура поверхностей: без неё Save из редактора откатывал Select. */
  texture: SceneRecord['texture'];
  primitives: SceneRecord['primitives'];
  tokens: SceneRecord['tokens'];
  /**
   * Переходы сцены. Поле передаётся всегда, когда оно есть у черновика, в том
   * числе пустым массивом: `[]` — явная очистка порталов при PATCH, а
   * отсутствие поля оставило бы старые переходы на сервере.
   */
  portals?: SceneRecord['portals'];
  visibleToPlayers: boolean;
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
    texture: scene.texture,
    primitives: scene.primitives,
    // Страховка для старых черновиков: memberId допустим только у PC,
    // иначе сервер отклоняет весь PATCH. Инспектор уже не пишет его NPC/врагам.
    tokens: scene.tokens.map((token) => {
      if (token.kind === 'pc' || token.memberId === undefined) return token;
      const { memberId: _unused, ...rest } = token;
      return rest;
    }),
    ...(scene.portals === undefined
      ? {}
      : { portals: scene.portals.map((portal) => ({ ...portal })) }),
    visibleToPlayers: scene.visibleToPlayers,
    ...(scene.initiative === undefined ? {} : { initiative: scene.initiative }),
  };
}

/**
 * `If-Match` сцены: сервер принимает только `"<rev>"` — кавычки часть ETag.
 * Строка собирается в одном месте, а не в каждом вызове PATCH: однажды
 * заголовок без кавычек уже стоил неработающего переноса в папку.
 */
export function sceneIfMatch(rev: number): string {
  return formatIfMatch(rev);
}

/** Метаданные ответа сервера, которые нужно перенести в черновик. */
export interface SavedSceneMeta {
  rev: number;
  updatedAt: string;
}

/**
 * Черновик после успешного PATCH. Правки, сделанные во время запроса, уже
 * лежат в `current`, и затирать их устаревшим `sent` нельзя: иначе следующее
 * сохранение отправит старый снимок, а UI покажет «сохранено». Если сцена
 * успела смениться, новый черновик не трогаем вовсе.
 */
export function applySavedRevision(
  current: SceneRecord | null,
  sent: SceneRecord,
  saved: SavedSceneMeta,
): SceneRecord | null {
  if (!current || current.id !== sent.id) return current;
  return { ...current, rev: saved.rev, updatedAt: saved.updatedAt };
}
