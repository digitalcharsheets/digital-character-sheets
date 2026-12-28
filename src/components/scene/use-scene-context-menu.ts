'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';

import type { SceneContextMenuTarget } from '@/components/scene/scene-context-menu';
import type {
  SceneSelection,
  SceneTool,
} from '@/components/scene/scene-editor-types';
import { primitiveClickSelection } from '@/components/scene/scene-group-selection';
import { tokenClickSelection } from '@/components/scene/scene-token-group-selection';
import {
  primitiveAtPoint,
  primitiveIdsOf,
  selectionBounds,
  selectionCount,
  tokenAtPoint,
  tokenIdsOf,
  tokensAtPoint,
  type ScenePoint,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CANVAS MENU STATE ───────────────────────────────────
 * Состояние и триггеры контекстного меню канваса: ПКМ, кнопка `⋯`, клавиши
 * ContextMenu/Shift+F10 и долгий тап 500 мс (отмена при движении > 8 px).
 * Вынесено из `scene-canvas`, чтобы канвас не превышал бюджет строк и не
 * смешивал указатель с жестами меню.
 */

export interface SceneMenuState {
  target: SceneContextMenuTarget;
  position: { x: number; y: number };
  /**
   * Мировая точка, по которой открыто меню (ПКМ/долгий тап). Нужна
   * vertex-действиям: «Добавить вершину» проецирует её на ближайшее ребро.
   * У кнопки `⋯` и Shift+F10 точки нет — меню берёт центр габаритов.
   */
  point: ScenePoint | null;
}

export interface SceneMenuTrigger {
  left: number;
  top: number;
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_TOLERANCE_PX = 8;

/** Отступ кнопки «⋯» от краёв канваса (как у прежней позиции). */
const TRIGGER_EDGE_MARGIN = 44;
/** Зазор справа от рамки выделения. */
const TRIGGER_RIGHT_GAP = 6;
/** Зазор над/под рамкой выделения. */
const TRIGGER_ABOVE_GAP = 8;
/**
 * Запас вокруг токена, который кнопка «⋯» не должна задевать: кольца HP/хода
 * и подпись под токеном. Без него на планшете (кнопка 40×40 вместо 28×28)
 * триггер залезал на соседний токен.
 */
const TOKEN_GUARD_X = 48;
const TOKEN_GUARD_TOP = 8;
const TOKEN_GUARD_BOTTOM = 32;
/** Размер кнопки до первого замера: `icon-sm` (28×28). */
const TRIGGER_FALLBACK_SIZE = { width: 28, height: 28 };

/**
 * Наблюдать размер DOM-узла: сразу измерить, затем следить за ResizeObserver.
 * Возвращает функцию отписки, если наблюдатель доступен.
 */
function observeBox(
  node: HTMLElement,
  onBox: (box: DOMRect) => void,
): (() => void) | undefined {
  const measure = () => onBox(node.getBoundingClientRect());
  measure();
  if (typeof ResizeObserver === 'undefined') return undefined;
  const observer = new ResizeObserver(measure);
  observer.observe(node);
  return () => observer.disconnect();
}

export function useSceneContextMenu({
  scene,
  selection,
  readOnly,
  tool,
  spacePressed,
  containerRef,
  onSelect,
  getPointFromEvent,
  getClientFromCell,
  onLongPress,
  triggerRef,
}: {
  scene: SceneRecord;
  selection: SceneSelection;
  readOnly: boolean;
  tool: SceneTool;
  spacePressed: boolean;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  onSelect: (selection: SceneSelection) => void;
  getPointFromEvent: (event: {
    clientX: number;
    clientY: number;
  }) => ScenePoint | null;
  getClientFromCell: (point: ScenePoint) => { left: number; top: number };
  onLongPress: () => void;
  /** Кнопка «⋯»: по её реальному размеру считается безопасная позиция. */
  triggerRef?: MutableRefObject<HTMLButtonElement | null>;
}) {
  const [menu, setMenu] = useState<SceneMenuState | null>(null);
  const [triggerSize, setTriggerSize] = useState(TRIGGER_FALLBACK_SIZE);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const longPressRef = useRef<{
    timer: number;
    startX: number;
    startY: number;
  } | null>(null);

  const closeMenu = useCallback(() => setMenu(null), []);

  const cancelLongPress = useCallback(() => {
    const pending = longPressRef.current;
    if (pending) window.clearTimeout(pending.timer);
    longPressRef.current = null;
  }, []);

  useEffect(() => cancelLongPress, [cancelLongPress]);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (readOnly) return;
      event.preventDefault();
      // «Рамка» и «Нож» не открывают контекстное меню: ПКМ и долгий тап не
      // должны спорить с протяжкой рамки/разрезом.
      if (tool === 'marquee' || tool === 'knife') return;
      const targetElement = event.target as HTMLElement;
      if (
        targetElement.closest(
          'button, [data-label-editor], [data-shape-editor], [data-scene-context-menu]',
        )
      ) {
        return;
      }
      const point = getPointFromEvent(event);
      let target: SceneContextMenuTarget = 'empty';
      if (point) {
        const token = tokenAtPoint(scene, point);
        if (token) {
          const inGroup =
            selection !== null &&
            selectionCount(selection) > 1 &&
            tokenIdsOf(selection).includes(token.id);
          if (!inGroup) {
            // Одиночный токен под курсором выбирается группой (как обычный
            // клик); в стопке — одиночным, чтобы «Выбрать группу» в меню
            // оставалось доступным.
            const stack = tokensAtPoint(scene, point).length > 1;
            onSelect(tokenClickSelection(scene, token.id, stack));
          }
          target = 'selection';
        } else {
          const primitive = primitiveAtPoint(scene, point, 0.2);
          if (primitive) {
            // Выделение уже содержит этот примитив — не сужаем его и не
            // разворачиваем в группу (например, одиночный выбор Ctrl+кликом
            // или рамка): ПКМ лишь открывает меню. Иначе клик по участнику
            // выбирает группу целиком, как обычный клик.
            const alreadySelected = primitiveIdsOf(selection).includes(
              primitive.id,
            );
            if (!alreadySelected) {
              onSelect(primitiveClickSelection(scene, primitive.id));
            }
            target = 'selection';
          }
        }
      }
      setMenu({
        target,
        position: { x: event.clientX, y: event.clientY },
        point,
      });
    },
    [getPointFromEvent, onSelect, readOnly, scene, selection, tool],
  );

  const handleTriggerClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (menu) {
        setMenu(null);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      setMenu({
        target: 'selection',
        position: { x: rect.right - 8, y: rect.bottom + 4 },
        point: null,
      });
    },
    [menu],
  );

  const triggerPosition = useMemo<SceneMenuTrigger | null>(() => {
    if (
      readOnly ||
      tool === 'marquee' ||
      tool === 'knife' ||
      !selection ||
      !containerRef.current
    ) {
      return null;
    }
    const bounds = selectionBounds(scene, selection);
    if (!bounds) return null;
    const rect = containerRef.current.getBoundingClientRect();
    const topLeft = getClientFromCell({ x: bounds.x, y: bounds.y });
    const bottomRight = getClientFromCell({
      x: bounds.x + bounds.w,
      y: bounds.y + bounds.h,
    });
    const selectionBox = {
      left: Math.min(topLeft.left, bottomRight.left),
      top: Math.min(topLeft.top, bottomRight.top),
      right: Math.max(topLeft.left, bottomRight.left),
      bottom: Math.max(topLeft.top, bottomRight.top),
    };
    // Соседние (и собственные) токены с запасом под кольца и подпись: кнопка
    // «⋯» не должна закрывать их даже на планшете, где оверлей растягивает
    // её до 40×40.
    const tokenGuards = scene.tokens.map((token) => {
      const start = getClientFromCell({ x: token.x, y: token.y });
      const end = getClientFromCell({
        x: token.x + token.size,
        y: token.y + token.size,
      });
      return {
        left: Math.min(start.left, end.left) - TOKEN_GUARD_X,
        top: Math.min(start.top, end.top) - TOKEN_GUARD_TOP,
        right: Math.max(start.left, end.left) + TOKEN_GUARD_X,
        bottom: Math.max(start.top, end.top) + TOKEN_GUARD_BOTTOM,
      };
    });
    // Подписи могут быть шире токена и сдвигать кнопку вниз; реальные
    // прямоугольники токенов и подписей важнее расчётных.
    const domGuards = Array.from(
      containerRef.current.querySelectorAll<HTMLElement>(
        '[data-token-id], [data-testid="token-label"]',
      ),
    ).map((node) => {
      const nodeRect = node.getBoundingClientRect();
      return {
        left: nodeRect.left - rect.left,
        top: nodeRect.top - rect.top,
        right: nodeRect.right - rect.left,
        bottom: nodeRect.bottom - rect.top,
      };
    });
    const guards = [...tokenGuards, ...domGuards];
    const maxLeft = Math.max(8, rect.width - TRIGGER_EDGE_MARGIN);
    const maxTop = Math.max(8, rect.height - TRIGGER_EDGE_MARGIN);
    const clamp = (value: number, max: number) =>
      Math.min(max, Math.max(8, value));
    // Прежняя позиция справа от рамки идёт первой: если она ничего не
    // перекрывает (обычный desktop), кадр не меняется. На планшете она
    // залезает на соседний токен — тогда кнопка уходит над рамкой, слева или
    // под ней.
    const nearCandidates = [
      {
        left: clamp(selectionBox.right + TRIGGER_RIGHT_GAP, maxLeft),
        top: clamp(selectionBox.top - 18, maxTop),
      },
      {
        left: clamp(selectionBox.right - triggerSize.width, maxLeft),
        top: clamp(
          selectionBox.top - triggerSize.height - TRIGGER_ABOVE_GAP,
          maxTop,
        ),
      },
      {
        left: clamp(
          selectionBox.left - triggerSize.width - TRIGGER_RIGHT_GAP,
          maxLeft,
        ),
        top: clamp(selectionBox.top - 18, maxTop),
      },
      {
        left: clamp(selectionBox.right - triggerSize.width, maxLeft),
        top: clamp(selectionBox.bottom + TRIGGER_ABOVE_GAP, maxTop),
      },
    ];
    const cornerCandidates = [
      {
        left: Math.max(8, rect.width - triggerSize.width - 8),
        top: 8,
      },
      {
        left: 8,
        top: 8,
      },
    ];
    // Смешанный выбор плотнее обычного: свободный угол надёжнее соседней
    // позиции, которая может задеть подпись соседнего токена.
    // Смешанный выбор и планшетная кнопка 40×40 плотнее: свободный угол
    // надёжнее соседней позиции, которая может задеть подпись токена.
    const preferCorners = selection.kind === 'mixed' || triggerSize.width >= 40;
    const candidates = preferCorners
      ? [...cornerCandidates, ...nearCandidates]
      : [...nearCandidates, ...cornerCandidates];
    const overlapArea = (candidate: { left: number; top: number }) =>
      guards.reduce((area, guard) => {
        const width =
          Math.min(candidate.left + triggerSize.width, guard.right) -
          Math.max(candidate.left, guard.left);
        const height =
          Math.min(candidate.top + triggerSize.height, guard.bottom) -
          Math.max(candidate.top, guard.top);
        return area + (width > 0 && height > 0 ? width * height : 0);
      }, 0);
    const free = candidates.find((candidate) => overlapArea(candidate) === 0);
    if (free) return free;
    // Все позиции заняты (плотная сцена) — выбираем с минимальным перекрытием.
    return candidates.reduce((best, candidate) =>
      overlapArea(candidate) < overlapArea(best) ? candidate : best,
    );
  }, [
    containerRef,
    getClientFromCell,
    readOnly,
    scene,
    selection,
    tool,
    triggerSize,
    containerSize,
  ]);

  // Канвас меняет ширину после открытия панели/полосы: кнопка в углу не
  // должна остаться в координатах старого, более широкого контейнера.
  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    return observeBox(node, (box) => {
      setContainerSize((previous) =>
        Math.abs(previous.width - box.width) < 0.5 &&
        Math.abs(previous.height - box.height) < 0.5
          ? previous
          : { width: box.width, height: box.height },
      );
    });
  }, [containerRef]);

  // Размер кнопки зависит от полосы: на планшете оверлей редактора поднимает
  // её до 40×40. Меряем после монтирования и следим за изменением размера.
  const hasTrigger = triggerPosition !== null;
  useLayoutEffect(() => {
    if (!hasTrigger) return;
    const node = triggerRef?.current;
    if (!node) return;
    return observeBox(node, (box) => {
      if (box.width <= 0 || box.height <= 0) return;
      setTriggerSize((previous) =>
        Math.abs(previous.width - box.width) < 0.5 &&
        Math.abs(previous.height - box.height) < 0.5
          ? previous
          : { width: box.width, height: box.height },
      );
    });
  }, [hasTrigger, triggerRef]);

  useEffect(() => {
    if (readOnly || tool === 'marquee' || tool === 'knife') return;
    const onKeyDown = (event: KeyboardEvent) => {
      const isMenuKey =
        event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
      if (!isMenuKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        document.querySelector(
          '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"], [data-scene-context-menu]',
        )
      ) {
        return;
      }
      if (!selection || !containerRef.current) return;
      const bounds = selectionBounds(scene, selection);
      if (!bounds) return;
      const anchor = getClientFromCell({
        x: bounds.x + bounds.w / 2,
        y: bounds.y,
      });
      const rect = containerRef.current.getBoundingClientRect();
      event.preventDefault();
      setMenu({
        target: 'selection',
        position: { x: rect.left + anchor.left, y: rect.top + anchor.top },
        point: null,
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [containerRef, getClientFromCell, readOnly, scene, selection, tool]);

  const armLongPress = useCallback(
    (
      event: React.PointerEvent<HTMLDivElement>,
      target: SceneContextMenuTarget,
    ) => {
      cancelLongPress();
      if (
        readOnly ||
        tool !== 'select' ||
        spacePressed ||
        event.button !== 0 ||
        event.pointerType === 'mouse'
      ) {
        return;
      }
      const startX = event.clientX;
      const startY = event.clientY;
      const timer = window.setTimeout(() => {
        longPressRef.current = null;
        onLongPress();
        const point = getPointFromEvent({ clientX: startX, clientY: startY });
        setMenu({ target, position: { x: startX, y: startY }, point });
      }, LONG_PRESS_MS);
      longPressRef.current = { timer, startX, startY };
    },
    [
      cancelLongPress,
      getPointFromEvent,
      onLongPress,
      readOnly,
      spacePressed,
      tool,
    ],
  );

  const longPressPending = useCallback(() => longPressRef.current !== null, []);

  /**
   * Учитывает движение пальца: до 8 px жест ещё может стать долгим тапом,
   * дальше таймер отменяется и начинается обычное перетаскивание.
   * Возвращает true, если движение уже превысило порог.
   */
  const longPressMoved = useCallback((clientX: number, clientY: number) => {
    const pending = longPressRef.current;
    if (!pending) return false;
    if (
      Math.hypot(clientX - pending.startX, clientY - pending.startY) >
      LONG_PRESS_TOLERANCE_PX
    ) {
      window.clearTimeout(pending.timer);
      longPressRef.current = null;
      return true;
    }
    return false;
  }, []);

  return {
    menu,
    closeMenu,
    handleContextMenu,
    handleTriggerClick,
    triggerPosition,
    armLongPress,
    cancelLongPress,
    longPressPending,
    longPressMoved,
  };
}
