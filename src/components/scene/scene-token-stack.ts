'use client';

import { useCallback, useRef, useState, type PointerEvent } from 'react';

import {
  pressToken,
  type TokenPressDrag,
} from '@/components/scene/scene-token-drag';
import {
  sameSelection,
  toggleTokenGroupInSelection,
  tokenClickSelection,
} from '@/components/scene/scene-token-group-selection';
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

/**
 * Токены рядом с точкой касания (в клетках): для тача/пера палец больше
 * токена, поэтому точка чуть мимо кружка всё ещё считается попаданием.
 * Сортировка — по расстоянию до прямоугольника токена: ближайший сверху.
 * Точное попадание (`tokensAtPoint`) всегда приоритетнее.
 */
function tokensNearPoint(
  scene: SceneRecord,
  point: ScenePoint,
  tolerance: number,
): SceneToken[] {
  if (tolerance <= 0) return [];
  const hits: Array<{ token: SceneToken; dist: number }> = [];
  for (const token of scene.tokens) {
    const half = token.size / 2;
    const dx = Math.max(0, Math.abs(point.x - (token.x + half)) - half);
    const dy = Math.max(0, Math.abs(point.y - (token.y + half)) - half);
    const dist = Math.hypot(dx, dy);
    if (dist <= tolerance) hits.push({ token, dist });
  }
  return hits.sort((a, b) => a.dist - b.dist).map((hit) => hit.token);
}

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
  /**
   * Выделение на pointerdown: вся токен-группа (обычный клик по одиночному
   * токену), одиночный токен (Ctrl/Cmd, Alt, перебор стопки) или сохранённое
   * множественное выделение, которое жест не сужает.
   */
  pressSelection: SceneSelection;
  /** Выделение после чистого клика; null — `pressSelection` уже финальное. */
  clickSelection: SceneSelection | null;
  /** Shift-клик: переключить выделение и не начинать drag. */
  toggle: boolean;
}

/**
 * План жеста по токену:
 * - стопка ≥2: обычный клик перебирает токены по кругу (как раньше), Alt —
 *   всегда следующий, Ctrl/Cmd — одиночный токен без перебора; Shift
 *   переключает группу токена (Ctrl+Shift — только токен);
 * - одиночный токен под курсором: обычный клик выбирает его токен-группу,
 *   Ctrl/Cmd (и Alt) — только этот токен, Shift переключает группу;
 * - уже собранное множественное выделение (рамка/Shift), в которое входит
 *   нажатый токен, обычный клик не рушит — drag тянет его целиком;
 * - Shift-жест не перебирает стопку: `pressSelection` считает toggle заранее.
 */
export function planTokenPress(
  scene: SceneRecord,
  point: ScenePoint,
  selection: SceneSelection,
  modifiers: TokenPressModifiers,
  tolerance = 0,
): TokenPressPlan | null {
  let candidates = tokensAtPoint(scene, point);
  if (candidates.length === 0 && tolerance > 0) {
    candidates = tokensNearPoint(scene, point, tolerance);
  }
  if (candidates.length === 0) return null;

  const singleModifier = modifiers.ctrlKey || modifiers.metaKey;
  const selectedIds = tokenIdsOf(selection);
  const selected = new Set(selectedIds);
  const currentIndex = candidates.findIndex((token) => selected.has(token.id));
  const keepMulti = selectedIds.length > 1;

  if (modifiers.shiftKey) {
    const press = candidates[0];
    return {
      candidates,
      press,
      click: null,
      pressSelection: toggleTokenGroupInSelection(
        scene,
        selection,
        press.id,
        singleModifier,
      ),
      clickSelection: null,
      toggle: true,
    };
  }

  const stack = candidates.length > 1;

  // Alt — перебор стопки и одиночный токен; Ctrl/Cmd — одиночный без
  // перебора. В обоих случаях выделение сужается до одного токена, даже
  // если до этого была выбрана группа или набор: «одиночный (Ctrl/Alt) —
  // только он».
  if (modifiers.altKey) {
    const nextIndex = stack
      ? (currentIndex >= 0 ? currentIndex + 1 : 1) % candidates.length
      : 0;
    const next = candidates[nextIndex];
    const single: SceneSelection = { kind: 'token', id: next.id };
    return {
      candidates,
      press: next,
      click: next,
      pressSelection: single,
      clickSelection: single,
      toggle: false,
    };
  }

  if (singleModifier) {
    const press = candidates[0];
    return {
      candidates,
      press,
      click: null,
      pressSelection: { kind: 'token', id: press.id },
      clickSelection: null,
      toggle: false,
    };
  }

  // Уже выбранный токен остаётся тем, что тянется: иначе drag по стопке
  // утаскивал бы верхний токен вместо выбранного под ним или рушил группу.
  const press = currentIndex >= 0 ? candidates[currentIndex] : candidates[0];
  if (keepMulti && selected.has(press.id)) {
    return {
      candidates,
      press,
      click: null,
      pressSelection: selection,
      clickSelection: null,
      toggle: false,
    };
  }

  if (stack) {
    // Стопка: обычный клик перебирает токены и выбирает одиночный. Группу в
    // стопке берут рамкой, Shift+кликом или пунктом меню «Выбрать группу».
    const clickIndex =
      currentIndex >= 0 ? (currentIndex + 1) % candidates.length : 0;
    const click = candidates[clickIndex];
    return {
      candidates,
      press,
      click,
      pressSelection: { kind: 'token', id: press.id },
      clickSelection: { kind: 'token', id: click.id },
      toggle: false,
    };
  }

  // Одиночный токен под курсором: обычный клик выбирает его токен-группу
  // (или только его, если группы нет), drag тянет всю группу.
  const groupSelection = tokenClickSelection(scene, press.id);
  return {
    candidates,
    press,
    click: press,
    pressSelection: groupSelection,
    clickSelection: groupSelection,
    toggle: false,
  };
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
    tolerance?: number,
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
  const pendingClickRef = useRef<SceneSelection>(null);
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
      tolerance = 0,
    ): boolean => {
      const plan = planTokenPress(scene, point, selection, event, tolerance);
      if (!plan) return false;
      pendingClickRef.current = plan.clickSelection;
      // Старт жеста — сырая точка: drag токена идёт по четверть-сетке (0.25),
      // а не по полуклеточному снапу фигур.
      pressStartRef.current = point;
      pressToken({
        event,
        scene,
        selection,
        token: plan.press,
        start: point,
        pressSelection: plan.pressSelection,
        toggle: plan.toggle,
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
      // Групповой выбор уже применён на pointerdown: не повторяем onSelect.
      if (sameSelection(selection, pending)) return;
      onSelect(pending);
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
