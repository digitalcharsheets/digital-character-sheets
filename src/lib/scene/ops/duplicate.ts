import { newScenePrimitiveId, newSceneTokenId } from '@/lib/storage/shared';

import type { ScenePrimitive, SceneRecord } from '../model';
import {
  primitiveBounds,
  SCENE_SNAP,
  snapCell,
  translatePrimitive,
} from './edit';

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
  const copies = selected.map((token) => ({
    ...token,
    id: newSceneTokenId(),
    x: clamp(snapCell(token.x + offset), 0, scene.grid.cols - token.size),
    y: clamp(snapCell(token.y + offset), 0, scene.grid.rows - token.size),
  }));
  return {
    scene: { ...scene, tokens: [...scene.tokens, ...copies] },
    ids: copies.map((token) => token.id),
  };
}

export function insertPrimitives(
  scene: SceneRecord,
  primitives: ScenePrimitive[],
): DuplicatedPrimitives {
  const copies = primitives.map((primitive) => ({
    ...structuredClone(primitive),
    id: newScenePrimitiveId(),
  })) as ScenePrimitive[];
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
  const bounds = selected.map((primitive) => primitiveBounds(primitive));
  const left = Math.min(...bounds.map((item) => item.x));
  const top = Math.min(...bounds.map((item) => item.y));
  const right = Math.max(...bounds.map((item) => item.x + item.w));
  const bottom = Math.max(...bounds.map((item) => item.y + item.h));
  // Дубликат не должен выезжать за сетку: у правого/нижнего края сдвигаем
  // в противоположную сторону, а если фигура во всю ширину — оставляем на
  // месте (наложение допустимо, невалидная координата — нет).
  let dx = offset;
  if (right + dx > scene.grid.cols) {
    dx = left - dx >= 0 ? -dx : scene.grid.cols - right;
  }
  let dy = offset;
  if (bottom + dy > scene.grid.rows) {
    dy = top - dy >= 0 ? -dy : scene.grid.rows - bottom;
  }
  const copies = selected.map((primitive) => {
    const copy = {
      ...translatePrimitive(primitive, dx, dy),
      id: newScenePrimitiveId(),
    } as ScenePrimitive;
    return copy;
  });
  return {
    scene: {
      ...scene,
      primitives: [...scene.primitives, ...copies],
    },
    ids: copies.map((primitive) => primitive.id),
  };
}
