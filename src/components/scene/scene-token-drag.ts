import type { PointerEvent } from 'react';

import {
  tokenIdsOf,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type SceneToken,
} from '@/lib/scene';

import { tokenClickSelection } from './scene-token-group-selection';

/**
 * ─── LANDMARK: SCENE TOKEN DRAG ───────────────────────────────────────────
 * Начало жеста по токену, общее для редактора и ведения: одиночный токен
 * тянется за точку захвата, выбранная токен-группа (или сохранённый
 * множественный набор) — целиком, с общим клэмпом из ядра. Вынесено из
 * канвасов, чтобы редактор и run-режим не разъезжались в том, какой токен
 * считается выбранным и что попадает в drag.
 */
export type TokenPressDrag =
  | {
      kind: 'token';
      preview: SceneRecord;
      tokenId: string;
      start: ScenePoint;
      tokenX: number;
      tokenY: number;
    }
  | {
      kind: 'move';
      preview: SceneRecord;
      selection: SceneSelection;
      start: ScenePoint;
    };

/**
 * Совпадает ли содержимое сцены после жеста с исходным. Клик по объекту с
 * дрожанием указателя в пределах той же клетки не должен помечать сцену
 * грязной и добавлять пустой шаг undo: операции возвращают новые объекты
 * даже при нулевом сдвиге. Сначала сравниваем ссылки (обычно всё, кроме
 * затронутых объектов, то же самое), затем — содержимое.
 */
export function sameSceneContent(
  left: SceneRecord,
  right: SceneRecord,
): boolean {
  const sameRefs = <T>(first: T[], second: T[]): boolean =>
    first.length === second.length &&
    first.every((item, index) => item === second[index]);
  if (
    sameRefs(left.primitives, right.primitives) &&
    sameRefs(left.tokens, right.tokens)
  ) {
    return true;
  }
  return (
    JSON.stringify([left.primitives, left.tokens]) ===
    JSON.stringify([right.primitives, right.tokens])
  );
}

/**
 * Что тянется при нажатии на токен: одиночный токен (Ctrl/Alt или токен вне
 * группы) или всё выделение (группа/набор). `selection` — уже решённое
 * `planTokenPress` выделение на pointerdown; без него сохраняем прежнее
 * правило «множественный выбор с этим токеном не сужаем».
 */
export function tokenPress(
  scene: SceneRecord,
  selection: SceneSelection,
  token: SceneToken,
  start: ScenePoint,
  pressSelection?: SceneSelection,
): { selection: SceneSelection; drag: TokenPressDrag } {
  const selectedTokenIds = tokenIdsOf(selection);
  const nextSelection =
    pressSelection ??
    (selectedTokenIds.length > 1 && selectedTokenIds.includes(token.id)
      ? selection
      : tokenClickSelection(scene, token.id));
  const movesSelection = tokenIdsOf(nextSelection).length > 1;
  if (movesSelection) {
    return {
      selection: nextSelection,
      drag: {
        kind: 'move',
        preview: scene,
        selection: nextSelection,
        start,
      },
    };
  }
  return {
    selection: nextSelection,
    drag: {
      kind: 'token',
      preview: scene,
      tokenId: token.id,
      start,
      tokenX: token.x,
      tokenY: token.y,
    },
  };
}

/**
 * Нажатие на токен: Shift переключает группу (Ctrl+Shift — только токен),
 * обычный клик выбирает группу/одиночный по решению `planTokenPress` и
 * начинает перетаскивание. Общий вход для редактора и ведения; `onLongPress`
 * у редактора открывает контекстное меню.
 */
export function pressToken({
  event,
  scene,
  selection,
  token,
  start,
  pressSelection,
  toggle,
  onSelect,
  setDrag,
  setPreviewScene,
  onLongPress,
}: {
  event: PointerEvent<HTMLDivElement>;
  scene: SceneRecord;
  selection: SceneSelection;
  token: SceneToken;
  /** Сырая точка нажатия: старт drag-а (0.25-сетка токенов). */
  start: ScenePoint;
  /** Выделение, выбранное планом жеста (группа/одиночный/сохранённое). */
  pressSelection: SceneSelection;
  /** Shift-клик: только переключить выделение, drag не начинается. */
  toggle: boolean;
  onSelect: (selection: SceneSelection) => void;
  setDrag: (drag: TokenPressDrag) => void;
  setPreviewScene: (scene: SceneRecord) => void;
  onLongPress?: () => void;
}): void {
  if (toggle) {
    onSelect(pressSelection);
    return;
  }
  const press = tokenPress(scene, selection, token, start, pressSelection);
  onSelect(press.selection);
  if (event.pointerType !== 'mouse') {
    // Гасим совместимые mouse-события/выделение текста на тач-жесте; захват
    // указателя и pointermove продолжают работать.
    event.preventDefault();
  }
  event.currentTarget.setPointerCapture(event.pointerId);
  setDrag(press.drag);
  setPreviewScene(scene);
  onLongPress?.();
}
