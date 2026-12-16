import type { PointerEvent } from 'react';

import {
  toggleTokenInSelection,
  tokenIdsOf,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN DRAG ───────────────────────────────────────────
 * Начало жеста по токену, общее для редактора и ведения: одиночный токен
 * тянется за точку захвата, группа из Shift-выбора — целиком. Вынесено из
 * канвасов, чтобы редактор и run-режим не разъехались в том, какой токен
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

export function tokenPress(
  scene: SceneRecord,
  selection: SceneSelection,
  token: SceneToken,
  snapped: ScenePoint,
): { selection: SceneSelection; drag: TokenPressDrag } {
  const selectedTokenIds = tokenIdsOf(selection);
  const inGroup =
    selectedTokenIds.length > 1 && selectedTokenIds.includes(token.id);
  const nextSelection: SceneSelection = inGroup
    ? selection
    : { kind: 'token', id: token.id };
  if (inGroup) {
    return {
      selection: nextSelection,
      drag: {
        kind: 'move',
        preview: scene,
        selection: nextSelection,
        start: snapped,
      },
    };
  }
  return {
    selection: nextSelection,
    drag: {
      kind: 'token',
      preview: scene,
      tokenId: token.id,
      start: snapped,
      tokenX: token.x,
      tokenY: token.y,
    },
  };
}

/**
 * Нажатие на токен: Shift добавляет/убирает его из выбора, обычный клик
 * выбирает (или сохраняет группу) и начинает перетаскивание. Общий вход для
 * редактора и ведения; `onLongPress` у редактора открывает контекстное меню.
 */
export function pressToken({
  event,
  scene,
  selection,
  token,
  snapped,
  onSelect,
  setDrag,
  setPreviewScene,
  onLongPress,
}: {
  event: PointerEvent<HTMLDivElement>;
  scene: SceneRecord;
  selection: SceneSelection;
  token: SceneToken;
  snapped: ScenePoint;
  onSelect: (selection: SceneSelection) => void;
  setDrag: (drag: TokenPressDrag) => void;
  setPreviewScene: (scene: SceneRecord) => void;
  onLongPress?: () => void;
}): void {
  if (event.shiftKey) {
    onSelect(toggleTokenInSelection(selection, token.id));
    return;
  }
  const press = tokenPress(scene, selection, token, snapped);
  onSelect(press.selection);
  event.currentTarget.setPointerCapture(event.pointerId);
  setDrag(press.drag);
  setPreviewScene(scene);
  onLongPress?.();
}
