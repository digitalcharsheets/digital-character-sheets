'use client';

import {
  useCallback,
  useEffect,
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
import {
  primitiveAtPoint,
  selectionBounds,
  selectionCount,
  tokenAtPoint,
  tokenIdsOf,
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
}

export interface SceneMenuTrigger {
  left: number;
  top: number;
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_TOLERANCE_PX = 8;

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
}) {
  const [menu, setMenu] = useState<SceneMenuState | null>(null);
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
      // Инструмент «Рамка» не открывает контекстное меню: ПКМ и долгий тап
      // в нём не должны спорить с протяжкой рамки.
      if (tool === 'marquee') return;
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
          if (!inGroup) onSelect({ kind: 'token', id: token.id });
          target = 'selection';
        } else {
          const primitive = primitiveAtPoint(scene, point, 0.2);
          if (primitive) {
            const inGroup =
              selection !== null &&
              selectionCount(selection) > 1 &&
              (selection.kind === 'primitive' || selection.kind === 'mixed') &&
              (selection.kind === 'primitive'
                ? selection.ids
                : selection.primitiveIds
              ).includes(primitive.id);
            if (!inGroup) {
              onSelect({ kind: 'primitive', ids: [primitive.id] });
            }
            target = 'selection';
          }
        }
      }
      setMenu({ target, position: { x: event.clientX, y: event.clientY } });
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
      });
    },
    [menu],
  );

  const triggerPosition = useMemo<SceneMenuTrigger | null>(() => {
    if (readOnly || tool === 'marquee' || !selection || !containerRef.current) {
      return null;
    }
    const bounds = selectionBounds(scene, selection);
    if (!bounds) return null;
    const anchor = getClientFromCell({
      x: bounds.x + bounds.w,
      y: bounds.y,
    });
    const rect = containerRef.current.getBoundingClientRect();
    return {
      left: Math.min(
        Math.max(8, rect.width - 44),
        Math.max(8, anchor.left + 6),
      ),
      top: Math.min(
        Math.max(8, rect.height - 44),
        Math.max(8, anchor.top - 18),
      ),
    };
  }, [containerRef, getClientFromCell, readOnly, scene, selection, tool]);

  useEffect(() => {
    if (readOnly || tool === 'marquee') return;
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
        setMenu({ target, position: { x: startX, y: startY } });
      }, LONG_PRESS_MS);
      longPressRef.current = { timer, startX, startY };
    },
    [cancelLongPress, onLongPress, readOnly, spacePressed, tool],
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
