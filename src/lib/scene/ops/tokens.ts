import { newSceneTokenId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePoint,
  SceneRecord,
  SceneToken,
  SceneTokenKind,
  SceneTokenSize,
} from '../model';
import { flatTokenOrder } from '../occlusion';
import { snapTokenCell } from './grid';
import { pruneSingletonTokenGroups } from './group-membership';
import { clampTokenLocation, findNearestTokenPlacement } from './walls';

/**
 * ─── LANDMARK: SCENE TOKEN OPERATIONS ────────────────────────────────────
 * Токены: создание, привязка к листу, правка/перемещение/размер, удаление,
 * порядок отрисовки и попадание кликом. Вынесено из `ops/edit.ts`, чтобы
 * редакторский модуль не рос; публичный вход — по-прежнему `@/lib/scene`.
 *
 * Расстановка (D94): токен живёт на сетке 0.25, а стена (`role: 'wall'`) —
 * препятствие. Перемещение, смена размера и создание примагничивают токен к
 * ближайшей свободной четверть-клетке (`ops/walls.ts`); правка свойств
 * (подпись, видимость, HP) позицию не двигает — legacy-токен на стене
 * остаётся на месте до явного перемещения.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface MakeTokenOptions {
  kind?: SceneTokenKind;
  label: string;
  size?: SceneTokenSize;
  visible?: boolean;
  showHp?: boolean;
  memberId?: string;
  characterId?: string;
}

export function makeToken(
  grid: SceneGrid,
  point: ScenePoint,
  options: MakeTokenOptions,
): SceneToken {
  const size = options.size ?? 1;
  // Токен ставится по четверть-клетке (0.25), а не по сетке сцены 0.5: так
  // его можно придвинуть к стене без нахлёста (см. `ops/walls.ts`).
  const snapped = clampTokenLocation(grid, size, point.x, point.y);
  return {
    id: newSceneTokenId(),
    kind: options.kind ?? 'enemy',
    ...(options.memberId === undefined ? {} : { memberId: options.memberId }),
    ...(options.characterId === undefined
      ? {}
      : { characterId: options.characterId }),
    label: options.label,
    x: snapped.x,
    y: snapped.y,
    size,
    visible: options.visible ?? true,
    showHp: options.showHp ?? false,
  };
}

/**
 * Ручные виталии токена без листа. Инспектор правит их по одному полю, поэтому
 * хелпер сам держит инвариант `0 ≤ current ≤ max ≤ 9999` и целые числа.
 */
export function updateTokenManualVitals(
  scene: SceneRecord,
  id: string,
  patch: { current?: number; max?: number },
): SceneRecord {
  const token = scene.tokens.find((item) => item.id === id);
  if (!token) return scene;
  const base = token.manualVitals ?? { current: 0, max: 1 };
  const max = clamp(
    Math.round(patch.max ?? base.max),
    1,
    SCENE_LIMITS.manualVitalsMax,
  );
  const current = clamp(Math.round(patch.current ?? base.current), 0, max);
  return {
    ...scene,
    tokens: scene.tokens.map((item) =>
      item.id === id ? { ...item, manualVitals: { current, max } } : item,
    ),
  };
}

/** Поднять/опустить токен в массиве отрисовки. */
export function reorderToken(
  scene: SceneRecord,
  id: string,
  direction: 'forward' | 'backward',
): SceneRecord {
  const index = scene.tokens.findIndex((token) => token.id === id);
  if (index < 0) return scene;
  const target = direction === 'forward' ? index + 1 : index - 1;
  if (target < 0 || target >= scene.tokens.length) return scene;
  const tokens = [...scene.tokens];
  [tokens[index], tokens[target]] = [tokens[target], tokens[index]];
  return { ...scene, tokens };
}

export function addToken(scene: SceneRecord, token: SceneToken): SceneRecord {
  if (scene.tokens.length >= SCENE_LIMITS.tokensPerScene) return scene;
  // Новый токен не встаёт на стену: клик по стене примагничивает его к
  // ближайшей свободной четверть-клетке; если свободного места нет вовсе,
  // оставляем снапнутый угол (сцена целиком в стенах — вырожденный случай).
  const snapped = clampTokenLocation(scene.grid, token.size, token.x, token.y);
  const placed =
    findNearestTokenPlacement(scene, token.size, snapped) ?? snapped;
  return {
    ...scene,
    tokens: [...scene.tokens, { ...token, x: placed.x, y: placed.y }],
  };
}

/**
 * Связать токен с листом. `memberId` хранится только у PC: у NPC/врагов
 * сервер разрешает только `characterId`, иначе PATCH отклоняется
 * (`memberId is allowed for pc tokens only`). Раньше инспектор ставил
 * `memberId` всем видам — сцена с привязанным врагом не сохранялась.
 */
export function linkTokenToSheet(
  scene: SceneRecord,
  tokenId: string,
  link: {
    kind: SceneTokenKind;
    memberId?: string;
    characterId?: string;
    characterName?: string;
  },
): SceneRecord {
  if (link.characterId === undefined) {
    return updateToken(scene, tokenId, {
      memberId: undefined,
      characterId: undefined,
    });
  }
  return updateToken(scene, tokenId, {
    // При смене вида связь с участником снимается: memberId допустим только
    // у PC, иначе PATCH отклоняется.
    ...(link.kind === 'pc'
      ? link.memberId === undefined
        ? {}
        : { memberId: link.memberId }
      : { memberId: undefined }),
    characterId: link.characterId,
    ...(link.characterName === undefined ? {} : { label: link.characterName }),
  });
}

export function updateToken(
  scene: SceneRecord,
  id: string,
  patch: Partial<SceneToken>,
): SceneRecord {
  const target = scene.tokens.find((token) => token.id === id);
  if (!target) return scene;
  const next: SceneToken = { ...target, ...patch };
  // `undefined` в патче означает «отвязать»: JSON его всё равно выбросит,
  // но в состоянии редактора поле не должно оставаться.
  if (next.memberId === undefined) delete next.memberId;
  // memberId сервер принимает только у PC: после смены вида старый
  // владелец иначе остался бы в токене и PATCH упал бы с 400.
  if (next.kind !== 'pc') delete next.memberId;
  if (next.characterId === undefined) delete next.characterId;
  if (next.groupId === undefined) delete next.groupId;
  if (next.manualVitals === undefined) delete next.manualVitals;
  if (next.opacity !== undefined) {
    const raw = Number.isFinite(next.opacity)
      ? next.opacity
      : SCENE_LIMITS.opacityMax;
    next.opacity = clamp(raw, SCENE_LIMITS.opacityMin, SCENE_LIMITS.opacityMax);
  }
  const size = next.size;
  const positionChanged = patch.x !== undefined || patch.y !== undefined;
  const sizeChanged = patch.size !== undefined && patch.size !== target.size;
  if (positionChanged || sizeChanged) {
    // Перемещение/смена размера: снап 0.25, затем обход стен. Если новый
    // размер не помещается (коридор уже), оставляем прежний размер и место,
    // а не ставим токен на стену.
    const snapped = clampTokenLocation(scene.grid, size, next.x, next.y);
    const placed = findNearestTokenPlacement(scene, size, snapped, {
      ignoreTokenIds: [id],
    });
    if (placed) {
      next.x = placed.x;
      next.y = placed.y;
    } else if (sizeChanged && !positionChanged) {
      next.size = target.size;
      next.x = target.x;
      next.y = target.y;
    } else {
      next.x = target.x;
      next.y = target.y;
    }
  } else {
    // Правка свойств (видимость, подпись, HP…): позицию не двигаем, только
    // держим внутри сетки и на четверть-сетке (legacy-токен на стене
    // остаётся на месте до явного перемещения).
    next.x = clamp(snapTokenCell(next.x), 0, scene.grid.cols - size);
    next.y = clamp(snapTokenCell(next.y), 0, scene.grid.rows - size);
  }
  return {
    ...scene,
    tokens: scene.tokens.map((token) => (token.id === id ? next : token)),
  };
}

/**
 * Удалить один или несколько токенов, не оставляя инициативу со ссылками на
 * них: строка с исчезнувшим токеном или текущий ход на нём делают сцену
 * невалидной при следующем сохранении (`initiative entry references an
 * unknown token`), и PATCH отвечает 400. Поэтому записи инициативы и
 * `turnTokenId` очищаются здесь же; сам трекер (enabled/round) сохраняем.
 * Группа, от которой остался один токен, теряет `groupId`
 * (`pruneSingletonTokenGroups`): невидимого одиночного остатка быть не должно.
 */
export function removeTokens(
  scene: SceneRecord,
  ids: readonly string[],
): SceneRecord {
  const removed = new Set(ids);
  const tokens = scene.tokens.filter((token) => !removed.has(token.id));
  const next: SceneRecord = !scene.initiative
    ? { ...scene, tokens }
    : {
        ...scene,
        tokens,
        initiative: {
          ...scene.initiative,
          entries: scene.initiative.entries.filter(
            (entry) => !removed.has(entry.tokenId),
          ),
          turnTokenId:
            scene.initiative.turnTokenId !== null &&
            removed.has(scene.initiative.turnTokenId)
              ? null
              : scene.initiative.turnTokenId,
        },
      };
  return pruneSingletonTokenGroups(next);
}

export function removeToken(scene: SceneRecord, id: string): SceneRecord {
  return removeTokens(scene, [id]);
}

export function moveToken(
  scene: SceneRecord,
  id: string,
  point: ScenePoint,
): SceneRecord {
  const token = scene.tokens.find((item) => item.id === id);
  if (!token) return scene;
  // Примагничивание к ближайшей свободной от стен позиции: при перетаскивании
  // на стену токен обходит её, а не встаёт поверх.
  const snapped = clampTokenLocation(scene.grid, token.size, point.x, point.y);
  const placed =
    findNearestTokenPlacement(scene, token.size, snapped, {
      ignoreTokenIds: [id],
    }) ?? snapped;
  return updateToken(scene, id, placed);
}

/**
 * Все токены под точкой в порядке «сверху вниз» (top-first) для flat:
 * обратный порядок отрисовки (база `y+size`, затем `x+size/2`, затем id).
 * Края включительно — как у `tokenAtPoint`, иначе клик по крайнему пикселю
 * проваливался бы в пустое место.
 */
export function tokensAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
): SceneToken[] {
  return flatTokenOrder(
    scene.tokens.filter(
      (token) =>
        point.x >= token.x &&
        point.x <= token.x + token.size &&
        point.y >= token.y &&
        point.y <= token.y + token.size,
    ),
  ).reverse();
}

/** Верхний токен под точкой; совместим с прежним выбором по клику. */
export function tokenAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
): SceneToken | null {
  return tokensAtPoint(scene, point)[0] ?? null;
}
