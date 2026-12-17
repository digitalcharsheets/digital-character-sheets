'use client';

import { useCallback, useRef, useState, type PointerEvent } from 'react';

import {
  pressToken,
  type TokenPressDrag,
} from '@/components/scene/scene-token-drag';
import {
  tokenAtPoint,
  tokenIdsOf,
  tokensAtPoint,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type SceneToken,
} from '@/lib/scene';

export { tokensAtPoint };

/**
 * ─── LANDMARK: SCENE TOKEN STACK ──────────────────────────────────────────
 * Стопка перекрытых токенов под указателем: общая логика редактора и
 * экрана ведения. Flat-рендер рисует токены по глубине (`y+size`, затем
 * `x+size/2`, id), и `tokensAtPoint` из ядра отдаёт их в том же порядке
 * сверху вниз, поэтому клик-цикл и рендер не расходятся: мастер может
 * выбрать токен, закрытый передним.
 *
 * Hover и клик разделены намеренно: наведение поднимает только верхний
 * токен (для подсветки достаточно его), а выбор по клику идёт по всей
 * стопке. Начало перетаскивания не должно перебирать стопку: drag тянет
 * выбранный токен, если он в стопке, иначе верхний.
 */

export interface TokenPressModifiers {
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface TokenPressPlan {
  /** Все токены под точкой, сверху вниз. */
  candidates: SceneToken[];
  /** Токен, с которого начинается жест: его выбирает press и тянет drag. */
  press: SceneToken;
  /** Токен, который станет выбранным после чистого клика; null — цикла нет. */
  click: SceneToken | null;
}

/**
 * План жеста по токену:
 * - обычный клик: если выбранный токен есть в стопке — следующий по кругу,
 *   иначе верхний; повторный клик по той же точке перебирает стопку;
 * - Alt+клик: всегда следующий (при выборе вне стопки — за верхним);
 * - Shift и Ctrl/Meta: без перебора, выбор ведёт себя как раньше;
 * - групповая выборка (рамка/Shift): клик не рушит группу, drag тянет её.
 */
export function planTokenPress(
  scene: SceneRecord,
  point: ScenePoint,
  selection: SceneSelection,
  modifiers: TokenPressModifiers,
): TokenPressPlan | null {
  const candidates = tokensAtPoint(scene, point);
  if (candidates.length === 0) return null;

  if (modifiers.shiftKey) {
    return { candidates, press: candidates[0], click: null };
  }

  const selected = new Set(tokenIdsOf(selection));
  const currentIndex = candidates.findIndex((token) => selected.has(token.id));

  if (modifiers.altKey) {
    const nextIndex =
      candidates.length > 1
        ? (currentIndex >= 0 ? currentIndex + 1 : 1) % candidates.length
        : 0;
    const next = candidates[nextIndex];
    return { candidates, press: next, click: next };
  }

  const singleToken = selection === null || selection.kind === 'token';
  if (!singleToken || modifiers.ctrlKey || modifiers.metaKey) {
    return { candidates, press: candidates[0], click: null };
  }

  // Уже выбранный токен остаётся тем, что тянется: иначе drag по стопке
  // утаскивал бы верхний токен вместо выбранного под ним.
  const press = currentIndex >= 0 ? candidates[currentIndex] : candidates[0];
  const clickIndex =
    candidates.length > 1
      ? (currentIndex >= 0 ? currentIndex + 1 : 0) % candidates.length
      : 0;
  return { candidates, press, click: candidates[clickIndex] };
}

export interface TokenHoverState {
  hoveredTokenId: string | null;
  /** Обновить hover по точке; тот же id не вызывает ререндер. */
  hoverAt: (scene: SceneRecord, point: ScenePoint | null) => void;
  clearHover: () => void;
}

/** Hover верхнего токена под указателем; для read-only канвасов не нужен. */
export function useTokenHover(): TokenHoverState {
  const [hoveredTokenId, setHoveredTokenId] = useState<string | null>(null);

  const hoverAt = useCallback(
    (scene: SceneRecord, point: ScenePoint | null) => {
      const next = point ? (tokenAtPoint(scene, point)?.id ?? null) : null;
      setHoveredTokenId((current) => (current === next ? current : next));
    },
    [],
  );

  const clearHover = useCallback(() => {
    setHoveredTokenId((current) => (current === null ? current : null));
  }, []);

  return { hoveredTokenId, hoverAt, clearHover };
}

export interface TokenStackGestureOptions {
  scene: SceneRecord;
  selection: SceneSelection;
  onSelect: (selection: SceneSelection) => void;
  setDrag: (drag: TokenPressDrag) => void;
  setPreviewScene: (scene: SceneRecord) => void;
}

export interface TokenStackGesture {
  hoveredTokenId: string | null;
  /**
   * Начать жест по точке. Возвращает true, если под точкой есть токен
   * (выбор и drag уже запущены); false — обрабатывать точку как пустую.
   */
  pressAt: (
    event: PointerEvent<HTMLDivElement>,
    point: ScenePoint,
    snapped: ScenePoint,
    onLongPress?: () => void,
  ) => boolean;
  hoverAt: (point: ScenePoint | null) => void;
  clearHover: () => void;
  /** Сбросить hover и кандидата на клик перед началом любого жеста. */
  beginGesture: () => void;
  /** Сдвиг по сетке означает drag: стопку после него не перебираем. */
  noteMove: (target: ScenePoint) => void;
  /**
   * Завершить жест токена. `moved` — сцена реально изменилась; если нет,
   * чистый клик перебирает стопку под курсором.
   */
  finish: (moved: boolean) => void;
  /** Жест отменён или указатель ушёл: клик не засчитываем. */
  cancelClick: () => void;
}

/**
 * Жест по токену для обоих канвасов: hover верхнего, drag выбранного,
 * перебор стопки на чистом клике. Канвас решает, когда начинается drag/pan
 * или рисование, и вызывает эти методы; здесь только состояние токенов.
 */
export function useTokenStackGesture({
  scene,
  selection,
  onSelect,
  setDrag,
  setPreviewScene,
}: TokenStackGestureOptions): TokenStackGesture {
  const { hoveredTokenId, hoverAt: updateHover, clearHover } = useTokenHover();
  const pendingClickRef = useRef<string | null>(null);
  const pressStartRef = useRef<ScenePoint | null>(null);

  const beginGesture = useCallback(() => {
    pendingClickRef.current = null;
    pressStartRef.current = null;
    clearHover();
  }, [clearHover]);

  const pressAt = useCallback(
    (
      event: PointerEvent<HTMLDivElement>,
      point: ScenePoint,
      snapped: ScenePoint,
      onLongPress?: () => void,
    ): boolean => {
      const plan = planTokenPress(scene, point, selection, event);
      if (!plan) return false;
      pendingClickRef.current = plan.click?.id ?? null;
      pressStartRef.current = snapped;
      pressToken({
        event,
        scene,
        selection,
        token: plan.press,
        snapped,
        onSelect,
        setDrag,
        setPreviewScene,
        onLongPress,
      });
      return true;
    },
    [onSelect, scene, selection, setDrag, setPreviewScene],
  );

  const hoverAt = useCallback(
    (point: ScenePoint | null) => updateHover(scene, point),
    [scene, updateHover],
  );

  const noteMove = useCallback((target: ScenePoint) => {
    const start = pressStartRef.current;
    if (start && (target.x !== start.x || target.y !== start.y)) {
      pendingClickRef.current = null;
    }
  }, []);

  const finish = useCallback(
    (moved: boolean) => {
      const pending = pendingClickRef.current;
      pendingClickRef.current = null;
      pressStartRef.current = null;
      if (moved || !pending) return;
      if (selection?.kind === 'token' && selection.id === pending) return;
      onSelect({ kind: 'token', id: pending });
    },
    [onSelect, selection],
  );

  const cancelClick = useCallback(() => {
    pendingClickRef.current = null;
    pressStartRef.current = null;
  }, []);

  return {
    hoveredTokenId,
    pressAt,
    hoverAt,
    clearHover,
    beginGesture,
    noteMove,
    finish,
    cancelClick,
  };
}
