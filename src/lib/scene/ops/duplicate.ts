import { newScenePrimitiveId, newSceneTokenId } from '@/lib/storage/shared';

import type { ScenePrimitive, SceneRecord, SceneToken } from '../model';
import { primitiveMoveBounds, SCENE_SNAP, translatePrimitive } from './edit';
import { fitShift, snapTokenCell } from './grid';
import { remapCopiedGroupIds } from './group-membership';
import { clampTokenLocation, findNearestTokenPlacement } from './walls';

/**
 * ─── LANDMARK: SCENE DUPLICATION ──────────────────────────────────────────
 * Дубликаты и вставка из буфера: новые id, сдвиг на полклетки и удержание
 * примитивов в сетке. Вынесены из `ops/edit.ts`, чтобы тот не превышал
 * бюджет строк; публичный вход — по-прежнему `@/lib/scene`.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Копии группы получают собственный `groupId`: иначе дубликат слился бы с
 * исходной группой (а вставка из буфера — с чужой группой той же сцены).
 * Если из группы скопирован один участник, группы у копии нет: одиночная
 * группа ничего не значит, и ops её не создают.
 */
export interface DuplicatedTokens {
  scene: SceneRecord;
  ids: string[];
}

/** Дублировать токены со сдвигом (игроки/враги на поле). */
export function duplicateTokens(
  scene: SceneRecord,
  ids: string[],
  offset = SCENE_SNAP,
): DuplicatedTokens {
  const selected = scene.tokens.filter((token) => ids.includes(token.id));
  if (selected.length === 0) return { scene, ids: [] };
  const copies = remapCopiedGroupIds(
    selected.map((token) => {
      // Сдвиг кратен 0.5 (как у фигур), затем снап на четверть-сетку и обход
      // стен: копия не встаёт на стену, а примагничивается к свободной точке.
      const desired = clampTokenLocation(
        scene.grid,
        token.size,
        token.x + offset,
        token.y + offset,
      );
      const placed =
        findNearestTokenPlacement(scene, token.size, desired) ?? desired;
      const copy: SceneToken = {
        ...token,
        id: newSceneTokenId(),
        x: snapTokenCell(placed.x),
        y: snapTokenCell(placed.y),
      };
      // Один лист — один связанный PC-токен: копия связанного игрока
      // становится несвязанной, иначе PATCH отверг бы дубль. Ручные виталии
      // копии сохраняем: без листа они становятся её HP.
      if (copy.kind === 'pc' && copy.characterId !== undefined) {
        delete copy.memberId;
        delete copy.characterId;
      }
      return copy;
    }),
  );
  return {
    scene: { ...scene, tokens: [...scene.tokens, ...copies] },
    ids: copies.map((token) => token.id),
  };
}

export function insertPrimitives(
  scene: SceneRecord,
  primitives: ScenePrimitive[],
): DuplicatedPrimitives {
  const copies = remapCopiedGroupIds(
    primitives.map((primitive) => ({
      ...structuredClone(primitive),
      id: newScenePrimitiveId(),
    })) as ScenePrimitive[],
  );
  if (copies.length === 0) return { scene, ids: [] };
  return {
    scene: { ...scene, primitives: [...scene.primitives, ...copies] },
    ids: copies.map((primitive) => primitive.id),
  };
}

export interface DuplicatedPrimitives {
  scene: SceneRecord;
  ids: string[];
}

/** Дублировать набор фигур со сдвигом на полклетки; ids — новые. */
export function duplicatePrimitives(
  scene: SceneRecord,
  ids: string[],
  offset = SCENE_SNAP,
): DuplicatedPrimitives {
  const selected = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (selected.length === 0) return { scene, ids: [] };
  const bounds = selected.map((primitive) => primitiveMoveBounds(primitive));
  const left = Math.min(...bounds.map((item) => item.x));
  const top = Math.min(...bounds.map((item) => item.y));
  const right = Math.max(...bounds.map((item) => item.x + item.w));
  const bottom = Math.max(...bounds.map((item) => item.y + item.h));
  // Дубликат не должен выезжать за сетку: у правого/нижнего края сдвигаем
  // в противоположную сторону, а если фигура во всю ширину — оставляем на
  // месте (наложение допустимо, невалидная координата — нет).
  const dx = fitShift(offset, left, right, scene.grid.cols);
  const dy = fitShift(offset, top, bottom, scene.grid.rows);
  const copies = remapCopiedGroupIds(
    selected.map((primitive) => ({
      ...translatePrimitive(primitive, dx, dy),
      id: newScenePrimitiveId(),
    })) as ScenePrimitive[],
  );
  return {
    scene: {
      ...scene,
      primitives: [...scene.primitives, ...copies],
    },
    ids: copies.map((primitive) => primitive.id),
  };
}
