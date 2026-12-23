'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';

import {
  addPrimitive,
  clampMarqueePoint,
  clampScenePoint,
  makeEllipse,
  makeRect,
  moveToken,
  primitiveAtPoint,
  translateSelectionInGrid,
  type ScenePoint,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import type { LabelEditing, ShapeEditing } from './scene-canvas-overlays';
import {
  advanceTransformDrag,
  isTransformDrag,
  nextTransformPreview,
} from './scene-canvas-transform';
import type {
  SceneDragState,
  SceneTool,
  SceneView,
} from './scene-editor-types';
import type { TokenStackGesture } from './scene-token-stack';
import { isContourTool } from './use-scene-contour-tool';

/**
 * ─── LANDMARK: SCENE CANVAS GESTURES ──────────────────────────────────────
 * Жесты канваса: пробел как временная «рука», панорама, движение drag-а
 * (токен/фигура/рамка/нож/рисование/трансформация) и двойной клик. Вынесены
 * из `scene-canvas`, чтобы канвас оставался в бюджете строк, а run-режим и
 * редактор одинаково понимали панораму и не держали две копии обработчика.
 */

const CANVAS_SELECTOR = '[data-testid="scene-canvas"]';
/**
 * Элементы, которым Space принадлежит по смыслу: поля, кнопки, ссылки и
 * открытые меню. Проверяются только внутри канваса (у редактора и
 * просмотрщика канвас вложен в `role="dialog"`, поэтому общий предок-диалог
 * здесь не признак чужого слоя).
 */
const CANVAS_CONTROL_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  'summary',
  '[contenteditable="true"]',
  '[role="menu"]',
  '[role="menuitem"]',
  '[role="listbox"]',
  '[role="option"]',
  '[data-scene-context-menu]',
].join(',');
/**
 * Открытые поверх канваса меню/диалоги: даже с фокусом на `body` Space
 * достаётся им.
 */
const OVERLAY_SELECTOR =
  '[role="alertdialog"], [role="menu"], [data-scene-context-menu]';

/**
 * Пробел включает панорамирование, когда фокус на канвасе (или его потомке,
 * кроме полей/кнопок/меню) либо на `body` после клика по карте. На элементах
 * управления и в открытых меню/диалогах Space не перехватывается: иначе
 * кнопка не нажималась бы, а поле не вводило пробел.
 */
function allowsSpacePan(target: EventTarget | null): boolean {
  if (target === document.body) {
    return document.querySelector(OVERLAY_SELECTOR) === null;
  }
  if (!(target instanceof Element)) return false;
  if (target.closest(CANVAS_SELECTOR) === null) return false;
  return target.closest(CANVAS_CONTROL_SELECTOR) === null;
}

/**
 * Пробел как временная «рука»: `true`, пока клавиша удерживается на канвасе.
 * Фокус на `body` — обычное состояние после клика по карте (контейнер не
 * фокусируемый); фокус на самом канвасе/его потомках тоже даёт панораму.
 */
export function useSpacePan(enabled = true): boolean {
  const [spacePressed, setSpacePressed] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabled) return;
      if (event.code !== 'Space' || !allowsSpacePan(event.target)) return;
      event.preventDefault();
      setSpacePressed(true);
    };
    // keyup слушаем и в выключенном режиме: иначе отпущенный после смены
    // read-only Space оставлял бы «руку» зажатой.
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [enabled]);
  return enabled && spacePressed;
}

/**
 * Отмена transform-жеста по Escape. Слушатель ставится один раз на `window`
 * в capture-фазе и живёт до размонтирования: шорткаты редактора тоже слушают
 * `window` в capture, но регистрируются в эффекте родителя — позже дочернего
 * канваса. Постоянный слушатель канваса остаётся первым в очереди и гасит
 * событие, не давая Esc снять выделение или закрыть редактор.
 */
export function useTransformEscape(
  active: boolean,
  onCancel: () => void,
): void {
  const stateRef = useRef({ active, onCancel });
  useEffect(() => {
    stateRef.current = { active, onCancel };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !stateRef.current.active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stateRef.current.onCancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}

export interface PanDrag {
  kind: 'pan';
  startClientX: number;
  startClientY: number;
  panX: number;
  panY: number;
}

/** Начать панораму с захватом указателя; возвращает состояние drag-а. */
export function beginPan(
  event: PointerEvent<HTMLDivElement>,
  view: SceneView,
): PanDrag {
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  return {
    kind: 'pan',
    startClientX: event.clientX,
    startClientY: event.clientY,
    panX: view.panX,
    panY: view.panY,
  };
}

export interface CanvasMoveOptions {
  scene: SceneRecord;
  tool: SceneTool;
  role: ScenePrimitiveRole;
  stack: Pick<TokenStackGesture, 'noteMove'>;
  setDrag: (drag: SceneDragState) => void;
  setPreviewScene: (scene: SceneRecord) => void;
}

/**
 * Движение начатого drag-а. Панорама и долгий клик обрабатываются в канвасе
 * до вызова: здесь только жесты над картой, для которых нужна точка в
 * мировых клетках. Трансформация идёт через `ops/transform.ts` от сцены на
 * старте жеста; остальные жесты сохраняют прежнюю семантику.
 */
export function moveCanvasDrag(
  event: { shiftKey: boolean },
  drag: SceneDragState,
  point: ScenePoint,
  options: CanvasMoveOptions,
): void {
  const { scene, tool, role, stack, setDrag, setPreviewScene } = options;
  if (isTransformDrag(drag)) {
    // Угол/масштаб считаются от оригинала жеста; Shift даёт шаг 15° или
    // равномерный масштаб. Кандидат может быть отклонён границей — тогда
    // превью остаётся на последнем допустимом кадре.
    const result = nextTransformPreview(drag, point, {
      shift: event.shiftKey,
    });
    setPreviewScene(result.preview);
    setDrag(advanceTransformDrag(drag, result));
    return;
  }

  if (drag.kind === 'token') {
    // Тянем токен за точку захвата, а не за левый верхний угол: иначе
    // токен «прыгает» под курсор при первом же движении. Цель — сырая
    // точка: `moveToken` сам снапит её на 0.25 и обходит стены.
    const target = clampMarqueePoint(point, scene.grid);
    stack.noteMove(target);
    setPreviewScene(
      moveToken(drag.preview, drag.tokenId, {
        x: drag.tokenX + (target.x - drag.start.x),
        y: drag.tokenY + (target.y - drag.start.y),
      }),
    );
    return;
  }

  if (drag.kind === 'marquee') {
    // Рамка идёт от курсора: текущая точка тоже сырая, без снапа.
    setDrag({ ...drag, current: clampMarqueePoint(point, scene.grid) });
    return;
  }

  if (drag.kind === 'knife') {
    // Линия разреза следует за курсором без снапа, как и рамка.
    setDrag({ ...drag, current: clampMarqueePoint(point, scene.grid) });
    return;
  }

  if (drag.kind === 'move') {
    // Сырая цель: сдвиг снапится внутри `translateSelectionInGrid`
    // (0.25 для токенов, 0.5 для смешанного набора/фигур).
    const target = clampMarqueePoint(point, scene.grid);
    stack.noteMove(target);
    setPreviewScene(
      translateSelectionInGrid(
        drag.preview,
        drag.selection,
        target.x - drag.start.x,
        target.y - drag.start.y,
      ),
    );
    return;
  }

  // Панорама обрабатывается в канвасе до вызова; сюда доходит только draw.
  if (drag.kind !== 'draw') return;
  const factory = tool === 'ellipse' ? makeEllipse : makeRect;
  const shape = factory(drag.preview.grid, drag.start, point, role);
  if (!shape) {
    setPreviewScene(drag.preview);
    return;
  }
  setPreviewScene(addPrimitive(drag.preview, shape));
}

export interface CanvasDoubleClickOptions {
  readOnly: boolean;
  tool: SceneTool;
  scene: SceneRecord;
  pointFromEvent: (event: {
    clientX: number;
    clientY: number;
  }) => ScenePoint | null;
  clientFromCell: (point: ScenePoint) => { left: number; top: number };
  containerElement: HTMLElement | null;
  finishContour: () => void;
  onSelect: (selection: SceneSelection) => void;
  setLabelEditing: (editing: LabelEditing | null) => void;
  setShapeEditing: (editing: ShapeEditing | null) => void;
  /**
   * Двойной клик по ребру/сегменту выделенной vertex-фигуры: вернуть `true`,
   * если точка обработана (вершина добавлена или клик пришёлся на ручку).
   */
  onVertexAdd?: (point: ScenePoint) => boolean;
}

/**
 * Двойной клик по карте: завершает контур, открывает поле метки или
 * мини-панель геометрии rect/ellipse. Позиция мини-панели прижата к краям
 * контейнера, чтобы она не уезжала за `overflow-hidden`.
 */
export function handleCanvasDoubleClick(
  event: { clientX: number; clientY: number },
  options: CanvasDoubleClickOptions,
): void {
  if (options.readOnly) return;
  if (isContourTool(options.tool)) {
    // Двойной клик завершает контур; недостающие точки не создают
    // вырожденную фигуру, а остаются в наборе до следующего клика.
    options.finishContour();
    return;
  }
  if (options.tool !== 'select') return;
  const point = options.pointFromEvent(event);
  if (!point) return;
  // Ручки вершин: двойной клик по ребру добавляет вершину; клик по ручке
  // поглощается, чтобы не пересоздавать выделение под ней.
  if (options.onVertexAdd?.(point)) return;
  const primitive = primitiveAtPoint(options.scene, point, 0.2);
  if (!primitive) return;
  options.onSelect({ kind: 'primitive', ids: [primitive.id] });
  if (primitive.kind === 'label') {
    options.setLabelEditing({
      id: primitive.id,
      text: primitive.text,
      ...options.clientFromCell({ x: primitive.x, y: primitive.y }),
    });
    return;
  }
  if (primitive.kind !== 'rect' && primitive.kind !== 'ellipse') return;
  const rect = options.containerElement?.getBoundingClientRect();
  if (!rect) return;
  options.setShapeEditing({
    id: primitive.id,
    left: Math.max(
      8,
      Math.min(event.clientX - rect.left + 8, rect.width - 250),
    ),
    top: Math.max(8, Math.min(event.clientY - rect.top + 8, rect.height - 150)),
  });
}
