'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type { CanvasMetrics } from '@/components/scene/scene-canvas-math';
import type {
  SceneTool,
  SceneView,
} from '@/components/scene/scene-editor-types';
import {
  addVertexAtPoint,
  advanceVertexDrag,
  beginVertexDrag,
  deleteVertexByHandle,
  finishVertexDrag,
  hitVertexHandle,
  nextVertexPreview,
  nudgeVertexByHandle,
  setVertexArcFlags,
  vertexHandleLabel,
  vertexOverlayFor,
  vertexPxPerCell,
  type VertexDrag,
} from '@/components/scene/scene-vertex-edit';
import type { SceneVertexOverlayProps } from '@/components/scene/scene-vertex-overlay';
import { useTranslation } from '@/context/language-context';
import {
  addVertexAt,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type VertexHandle,
  type VertexHandleSet,
  type VertexPathArcFlags,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VERTEX EDIT HOOK ─────────────────────────────────────
 * Состояние и жесты правки вершин для канваса: выбранная ручка, drag с
 * превью, двойной клик по ребру, клавиатура (стрелки/Delete/Esc) и колбэки
 * контекстного меню. Канвас остаётся в бюджете строк и только подключает
 * хук: `beginPointer`/`moveDrag`/`finishDrag` в обработчиках указателя,
 * `overlayProps` для слоя ручек и `menuProps` для меню.
 *
 * Drag живёт здесь, а не в общем `SceneDragState`: ручки не участвуют в
 * рамке/трансформации, а сцена превью подменяется через `preview`, который
 * канвас показывает вместо `scene` до коммита. Один pointerup = один
 * `onChange` (один шаг undo); Esc/pointercancel выбрасывают превью, а no-op
 * ops (та же ссылка `scene`) не создаёт шага истории.
 *
 * Клавиатурный слушатель ставится один раз на `window` в capture-фазе (как у
 * отмены transform-жеста): шорткаты редактора регистрируются в эффекте
 * родителя позже, поэтому стрелки/Delete/Esc выбранной ручки не доходят до
 * них и не двигают/не удаляют фигуру целиком. Без выбранной ручки слушатель
 * молчит — прежние шорткаты работают как раньше.
 */

const INLINE_FIELD_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[data-testid="scene-properties-panel"]',
].join(',');
const CANVAS_GUARD_SELECTOR =
  '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"], [data-scene-context-menu], [data-info-tip-content][data-state="open"]';

export interface SceneVertexEditOptions {
  scene: SceneRecord;
  selection: SceneSelection;
  tool: SceneTool;
  readOnly: boolean;
  view: SceneView;
  getMetrics: () => CanvasMetrics | null;
  /** Мировая точка открытого контекстного меню (для «Добавить вершину»). */
  worldPoint: ScenePoint | null;
  onChange: (next: SceneRecord) => void;
}

export interface SceneVertexMenuProps {
  tool: SceneTool;
  selectedHandleId: string | null;
  worldPoint: ScenePoint | null;
  onAddVertex: (primitiveId: string, point: ScenePoint) => void;
  onDeleteVertex: (primitiveId: string, handleId: string) => void;
  onSetArcFlags: (
    primitiveId: string,
    contour: number,
    segment: number,
    flags: VertexPathArcFlags,
  ) => void;
}

export interface SceneVertexEdit {
  overlay: VertexHandleSet | null;
  selectedHandleId: string | null;
  /** Сцена превью жеста; `null` — канвас показывает `scene`. */
  preview: SceneRecord | null;
  overlayProps: Omit<SceneVertexOverlayProps, 'positionOf'> | null;
  /** Подсказка о выбранной ручке (в нижней строке канваса); иначе null. */
  hint: string | null;
  menuProps: SceneVertexMenuProps;
  beginPointer: (
    event: ReactPointerEvent<HTMLDivElement>,
    point: ScenePoint,
  ) => boolean;
  moveDrag: (point: ScenePoint) => boolean;
  finishDrag: (cancelled?: boolean) => boolean;
  clearSelection: () => void;
  selectHandle: (handleId: string) => void;
  addAtPoint: (point: ScenePoint) => boolean;
}

export function useSceneVertexEdit({
  scene,
  selection,
  tool,
  readOnly,
  view,
  getMetrics,
  worldPoint,
  onChange,
}: SceneVertexEditOptions): SceneVertexEdit {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<SceneRecord | null>(null);
  const dragRef = useRef<VertexDrag | null>(null);
  const previewRef = useRef<SceneRecord | null>(null);

  // Во время drag ручки и направляющие идут за превью (кандидатом ops), а
  // не за исходной сценой; вне drag `displayScene === scene`.
  const displayScene = preview ?? scene;
  const overlay = useMemo(
    () => vertexOverlayFor(displayScene, selection, { tool, readOnly }),
    [displayScene, readOnly, selection, tool],
  );
  const selectedHandle =
    overlay && selectedId
      ? (overlay.handles.find((handle) => handle.id === selectedId) ?? null)
      : null;
  const selectedHandleId = selectedHandle ? selectedHandle.id : null;

  // Смена выделенной фигуры/сцены сбрасывает выбранную ручку: id вида
  // `poly:0:1` совпадает у разных фигур, и старая ручка не должна «оживать».
  const overlayKey = overlay ? overlay.primitiveId : null;
  const lastOverlayKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastOverlayKeyRef.current === overlayKey) return;
    lastOverlayKeyRef.current = overlayKey;
    setSelectedId(null);
  }, [overlayKey]);
  const clearSelection = useCallback(() => setSelectedId(null), []);
  const selectHandle = useCallback((handleId: string) => {
    setSelectedId(handleId);
  }, []);
  const cancelDrag = useCallback(() => {
    dragRef.current = null;
    previewRef.current = null;
    setPreview(null);
  }, []);

  const deleteSelected = () => {
    if (!overlay || !selectedHandle) return;
    const next = deleteVertexByHandle(
      scene,
      overlay.primitiveId,
      selectedHandle.id,
    );
    if (!next) return;
    setSelectedId(null);
    onChange(next);
  };

  const nudge = (dx: number, dy: number, shift: boolean) => {
    if (!overlay || !selectedHandle) return;
    const next = nudgeVertexByHandle(
      scene,
      overlay.primitiveId,
      selectedHandle.id,
      dx,
      dy,
      shift,
    );
    if (next) onChange(next);
  };

  // Актуальные значения для стабильного слушателя клавиатуры.
  const stateRef = useRef({
    dragging: false,
    overlay,
    selectedHandle,
    scene,
    onChange,
    clearSelection,
    cancelDrag,
    deleteSelected,
    nudge,
  });
  useEffect(() => {
    stateRef.current = {
      dragging: dragRef.current !== null,
      overlay,
      selectedHandle,
      scene,
      onChange,
      clearSelection,
      cancelDrag,
      deleteSelected,
      nudge,
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const state = stateRef.current;
      if (!state.dragging && !state.selectedHandle) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest(INLINE_FIELD_SELECTOR) || target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector(CANVAS_GUARD_SELECTOR)) return;
      if (state.dragging) {
        // Во время drag Esc отменяет жест и не снимает выбор ручки.
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        state.cancelDrag();
        return;
      }
      if (!state.overlay || !state.selectedHandle) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        state.clearSelection();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        // Даже если удалять нечего (минимум вершин у arc/полигона), событие
        // не отдаём шорткату: иначе Delete удалил бы фигуру целиком.
        event.preventDefault();
        event.stopImmediatePropagation();
        state.deleteSelected();
        return;
      }
      const dx =
        event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const dy =
        event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      if (dx === 0 && dy === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      state.nudge(dx, dy, event.shiftKey);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const beginPointer = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, point: ScenePoint): boolean => {
      if (!overlay) return false;
      const metrics = getMetrics();
      if (!metrics) return false;
      const hit = hitVertexHandle(overlay, point, {
        pxPerCell: vertexPxPerCell(metrics, view),
        pointerType: event.pointerType,
      });
      if (!hit) return false;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = beginVertexDrag(
        scene,
        overlay.primitiveId,
        hit.handle,
        point,
      );
      previewRef.current = scene;
      setPreview(scene);
      setSelectedId(hit.handle.id);
      return true;
    },
    [getMetrics, overlay, scene, view],
  );

  const moveDrag = (point: ScenePoint): boolean => {
    const current = dragRef.current;
    if (!current) return false;
    const result = nextVertexPreview(current, point);
    dragRef.current = advanceVertexDrag(current, result);
    previewRef.current = result.preview;
    setPreview(result.preview);
    return true;
  };

  const finishDrag = (cancelled = false): boolean => {
    const current = dragRef.current;
    if (!current) return false;
    dragRef.current = null;
    const next = cancelled
      ? null
      : finishVertexDrag(current, previewRef.current);
    previewRef.current = null;
    setPreview(null);
    if (next) onChange(next);
    return true;
  };

  const addAtPoint = (point: ScenePoint): boolean => {
    if (!overlay || overlay.kind === 'arc') return false;
    const metrics = getMetrics();
    if (!metrics) return false;
    const pxPerCell = vertexPxPerCell(metrics, view);
    // Двойной клик по ручке — не добавление вершины.
    if (hitVertexHandle(overlay, point, { pxPerCell, pointerType: 'mouse' })) {
      return true;
    }
    const next = addVertexAtPoint(scene, overlay.primitiveId, point, {
      pxPerCell,
      pointerType: 'mouse',
    });
    if (next === scene) return false;
    setSelectedId(null);
    onChange(next);
    return true;
  };

  const onAddVertex = useCallback(
    (primitiveId: string, point: ScenePoint) => {
      const next = addVertexAt(scene, primitiveId, point);
      if (next === scene) return;
      setSelectedId(null);
      onChange(next);
    },
    [onChange, scene],
  );
  const onDeleteVertex = useCallback(
    (primitiveId: string, handleId: string) => {
      const next = deleteVertexByHandle(scene, primitiveId, handleId);
      if (!next) return;
      setSelectedId(null);
      onChange(next);
    },
    [onChange, scene],
  );
  const onSetArcFlags = useCallback(
    (
      primitiveId: string,
      contour: number,
      segment: number,
      flags: VertexPathArcFlags,
    ) => {
      const next = setVertexArcFlags(
        scene,
        primitiveId,
        contour,
        segment,
        flags,
      );
      if (next) onChange(next);
    },
    [onChange, scene],
  );

  const handleLabel = useCallback(
    (handle: VertexHandle) => vertexHandleLabel(handle, t),
    [t],
  );
  const hint =
    overlay && selectedHandle
      ? t(
          overlay.kind === 'arc'
            ? 'scenes.arcSelectedHint'
            : 'scenes.vertexSelectedHint',
          { handle: handleLabel(selectedHandle) },
        )
      : null;
  const overlayProps = overlay
    ? {
        handles: overlay,
        selectedHandleId,
        ariaLabel: t('scenes.vertexHandlesLabel'),
        handleLabel,
        onSelect: selectHandle,
      }
    : null;
  const menuProps: SceneVertexMenuProps = {
    tool,
    selectedHandleId,
    worldPoint,
    onAddVertex,
    onDeleteVertex,
    onSetArcFlags,
  };

  return {
    overlay,
    selectedHandleId,
    preview,
    overlayProps,
    hint,
    menuProps,
    beginPointer,
    moveDrag,
    finishDrag,
    clearSelection,
    selectHandle,
    addAtPoint,
  };
}
