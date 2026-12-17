import {
  newSceneGroupId,
  newScenePrimitiveId,
  newSceneTokenId,
} from '@/lib/storage/shared';

import type { ScenePrimitive, SceneRecord, SceneToken } from '../model';
import {
  primitiveMoveBounds,
  SCENE_SNAP,
  snapCell,
  translatePrimitive,
} from './edit';
import { fitShift } from './grid';

/**
 * ─── LANDMARK: SCENE DUPLICATION ──────────────────────────────────────────
 * Дубликаты и вставка из буфера: новые id, сдвиг на полклетки и удержание
 * примитивов в сетке. Вынесены из `ops/edit.ts`, чтобы тот не превышал
 * бюджет строк; публичный вход — по-прежнему `@/lib/scene`.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Вставить копии примитивов из буфера, выдав им новые ids. */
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
  const copies = selected.map((token) => {
    const copy: SceneToken = {
      ...token,
      id: newSceneTokenId(),
      x: clamp(snapCell(token.x + offset), 0, scene.grid.cols - token.size),
      y: clamp(snapCell(token.y + offset), 0, scene.grid.rows - token.size),
    };
    // Один лист — один связанный PC-токен: копия связанного игрока
    // становится несвязанной, иначе PATCH отверг бы дубль. Ручные виталии
    // копии сохраняем: без листа они становятся её HP.
    if (copy.kind === 'pc' && copy.characterId !== undefined) {
      delete copy.memberId;
      delete copy.characterId;
    }
    return copy;
  });
  return {
    scene: { ...scene, tokens: [...scene.tokens, ...copies] },
    ids: copies.map((token) => token.id),
  };
}

/**
 * Копии группы получают собственный `groupId`: иначе дубликат слился бы с
 * исходной группой (а вставка из буфера — с чужой группой той же сцены).
 * Если из группы скопирован один участник, группы у копии нет: одиночная
 * группа ничего не значит, и ops её не создают.
 */
function remapCopiedGroups(copies: ScenePrimitive[]): ScenePrimitive[] {
  const counts = new Map<string, number>();
  for (const copy of copies) {
    if (copy.groupId === undefined) continue;
    counts.set(copy.groupId, (counts.get(copy.groupId) ?? 0) + 1);
  }
  const mapping = new Map<string, string>();
  return copies.map((copy) => {
    const sourceGroup = copy.groupId;
    if (sourceGroup === undefined) return copy;
    if ((counts.get(sourceGroup) ?? 0) < 2) {
      const { groupId: _dropped, ...rest } = copy;
      return rest as ScenePrimitive;
    }
    let next = mapping.get(sourceGroup);
    if (next === undefined) {
      next = newSceneGroupId();
      mapping.set(sourceGroup, next);
    }
    return { ...copy, groupId: next };
  });
}

export function insertPrimitives(
  scene: SceneRecord,
  primitives: ScenePrimitive[],
): DuplicatedPrimitives {
  const copies = remapCopiedGroups(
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
  const copies = remapCopiedGroups(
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
