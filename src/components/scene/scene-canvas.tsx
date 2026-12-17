'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MoreHorizontal } from 'lucide-react';

import {
  beginPan,
  useSpacePan,
} from '@/components/scene/scene-canvas-gestures';
import {
  handlePointList,
  resizeHandlesFor,
  singleResizablePrimitive,
} from '@/components/scene/scene-canvas-handles';
import {
  CANVAS_PADDING,
  canvasMetrics,
  cellPointFromClient,
  clampPan,
  clientFromCellPoint,
  portalMarkerPosition,
  useCanvasMetrics,
  zoomAtClient,
} from '@/components/scene/scene-canvas-math';
import {
  SceneCanvasHint,
  SceneLabelEditor,
  SceneShapeEditor,
  type LabelEditing,
  type ShapeEditing,
} from '@/components/scene/scene-canvas-overlays';
import { SceneContextMenu } from '@/components/scene/scene-context-menu';
import type {
  SceneDragState,
  SceneSelection,
  SceneTool,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { SceneMarqueeRect } from '@/components/scene/scene-marquee-rect';
import { ScenePortalMarkers } from '@/components/scene/scene-portal-markers';
import { SceneRunCanvas } from '@/components/scene/scene-run-canvas';
import { SceneSvg } from '@/components/scene/scene-svg';
import { sameSceneContent } from '@/components/scene/scene-token-drag';
import { useTokenStackGesture } from '@/components/scene/scene-token-stack';
import {
  useOcclusionMode,
  type OcclusionMode,
} from '@/components/scene/use-occlusion-mode';
import { useSceneContextMenu } from '@/components/scene/use-scene-context-menu';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import {
  addPrimitive,
  addToken,
  clampMarqueePoint,
  clampScenePoint,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  primitiveIdsOf,
  resizePrimitiveInGrid,
  resolveMarqueeSelection,
  SCENE_LIMITS,
  SCENE_PALETTE,
  selectionCount,
  togglePrimitiveInSelection,
  tokenIdsOf,
  toRenderModelFromRecord,
  translateSelectionInGrid,
  updateLabelText,
  type ResizeCorner,
  type ScenePoint,
  type ScenePortal,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE CANVAS ───────────────────────────────────────────────
 * Канвас редактора: та же векторная карта, что на экране игроков, плюс
 * указатель. Превью протяжки и перетаскивания живёт локально, а `onChange`
 * вызывается один раз по завершении жеста — иначе undo-стек получал бы по
 * кадру на каждое движение мыши.
 *
 * Прямоугольник и эллипс рисуются протяжкой, полигон и линия — кликами
 * (Enter/двойной клик завершает, Escape отменяет, Backspace убирает точку).
 * Выбранная фигура тянется целиком; Shift+клик добавляет её к выбору, а у
 * одной выбранной фигуры появляются угловые ручки масштаба. Роль поверхности
 * приходит из тулбара: геометрия и смысл разделены.
 *
 * Координаты считаются с учётом `preserveAspectRatio: meet`: карта
 * вписывается в контейнер с полями, и без поправки на letterbox токен прыгал
 * бы мимо курсора. Текст SVG не перехватывает указатель (см. `SceneSvg`),
 * поэтому подписи не выделяются при перетаскивании.
 */

interface SceneCanvasProps {
  scene: SceneRecord;
  /** Инструмент редактора; в run-режиме не используется. */
  tool?: SceneTool;
  /** Роль поверхности для рисования; в run-режиме не используется. */
  role?: ScenePrimitiveRole;
  selection: SceneSelection;
  view: SceneView;
  readOnly?: boolean;
  /**
   * Режим ведения: геометрия и примитивы заблокированы, интерактивны только
   * токены и переходы. Не путать с `readOnly` — тот выключает всё.
   */
  runMode?: boolean;
  /** run-режим: id сцены → название для подписей переходов. */
  portalTargetNames?: Record<string, string>;
  /** run-режим: клик по маркеру перехода. */
  onPortalActivate?: (portal: ScenePortal) => void;
  /**
   * Разрешить зум колесом в read-only просмотре. Превью в карточке и макет
   * экрана колесо не перехватывают, а полноэкранный просмотрщик — да: там
   * это единственный способ приблизить карту без кнопок.
   */
  wheelZoom?: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
  onViewChange: (view: SceneView) => void;
  /** memberId → цвет профиля (PC-токены в редакторе). */
  memberColors?: Record<string, string>;
  /** Режим перекрытий устройства; без пропа читается общий localStorage. */
  occlusionMode?: OcclusionMode;
  /**
   * Готовая render-модель для read-only просмотра (allowlist-вид с цветом PC
   * и HP-кольцами). В редакторе игнорируется: там карта строится из записи и
   * локального превью жеста.
   */
  renderModel?: SceneRenderModel;
  /** Действия выделения из контроллера редактора (для контекстного меню). */
  onDuplicateSelection?: () => void;
  onDeleteSelection?: () => void;
  onMoveSelectionLayer?: (direction: 'forward' | 'backward') => void;
  onApplySelectionRole?: (role: ScenePrimitiveRole) => void;
  onOpenPanel?: (
    tab: 'properties' | 'scene' | 'initiative',
    focusSelector?: string,
  ) => void;
  onClearSelection?: () => void;
  onFitView?: () => void;
  /** Новые метки: размер текста и прозрачность из второй строки тулбара. */
  labelSize?: number;
  labelOpacity?: number;
  /** Новые токены: вид и размер из второй строки тулбара. */
  tokenKind?: 'pc' | 'npc' | 'enemy';
  tokenSize?: 1 | 2 | 3;
}

const HANDLE_TOLERANCE = 0.45;

function SceneEditCanvas({
  scene,
  tool = 'select',
  role = 'floor',
  selection,
  view,
  readOnly = false,
  wheelZoom = false,
  onChange,
  onSelect,
  onViewChange,
  memberColors,
  occlusionMode: explicitOcclusionMode,
  renderModel,
  onDuplicateSelection,
  onDeleteSelection,
  onMoveSelectionLayer,
  onApplySelectionRole,
  onOpenPanel,
  onClearSelection,
  onFitView,
  labelSize = 1,
  labelOpacity = 1,
  tokenKind = 'enemy',
  tokenSize = 1,
  portalTargetNames,
}: SceneCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<SceneDragState | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  const [labelEditing, setLabelEditing] = useState<LabelEditing | null>(null);
  const [shapeEditing, setShapeEditing] = useState<ShapeEditing | null>(null);
  const [polyPoints, setPolyPoints] = useState<ScenePoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<ScenePoint | null>(null);
  const spacePressed = useSpacePan();
  const { mode: localOcclusionMode } = useOcclusionMode();
  const occlusionMode = explicitOcclusionMode ?? localOcclusionMode;
  // Hover верхнего токена и перебор стопки на чистом клике; drag тянет
  // выбранный токен, если он в стопке, и не перебирает её.
  const stack = useTokenStackGesture({
    scene,
    selection,
    onSelect,
    setDrag,
    setPreviewScene,
  });
  const { clearHover } = stack;

  // Геометрия канваса вынесена в `scene-canvas-math`: те же формулы нужны
  // run-канвасу, и расхождение координат сдвигало бы токен мимо курсора.
  const metrics = useCallback(
    () => canvasMetrics(containerRef.current, scene.grid),
    [scene.grid],
  );
  // Метрики для оверлея переходов: маркеры позиционируются в координатах
  // контейнера, поэтому не обрезаются о край карты и не плывут при зуме.
  const overlayMetrics = useCanvasMetrics(containerRef, scene.grid);

  // Восстановленная из хранилища панорама могла быть снята на другом размере
  // окна: как только контейнер измерен, поджимаем её тем же clampPan, что и
  // жесты. Пока метрик нет (нулевой/скрытый контейнер), вид остаётся как есть.
  const clampedSceneRef = useRef<string | null>(null);
  useEffect(() => {
    if (clampedSceneRef.current === scene.id) return;
    const currentMetrics =
      canvasMetrics(containerRef.current, scene.grid) ?? overlayMetrics;
    if (!currentMetrics) return;
    clampedSceneRef.current = scene.id;
    const clamped = clampPan(view, currentMetrics, scene.grid);
    if (clamped.panX !== view.panX || clamped.panY !== view.panY) {
      onViewChange(clamped);
    }
  }, [onViewChange, overlayMetrics, scene.grid, scene.id, view]);

  const pointFromEvent = useCallback(
    (event: { clientX: number; clientY: number }): ScenePoint | null =>
      cellPointFromClient(event, metrics(), view),
    [metrics, view],
  );

  const clientFromCell = useCallback(
    (point: ScenePoint): { left: number; top: number } =>
      clientFromCellPoint(point, metrics(), view),
    [metrics, view],
  );

  const clampPanView = useCallback(
    (next: SceneView): SceneView => clampPan(next, metrics(), scene.grid),
    [metrics, scene.grid],
  );

  const contextMenu = useSceneContextMenu({
    scene,
    selection,
    readOnly,
    tool,
    spacePressed,
    containerRef,
    onSelect,
    getPointFromEvent: pointFromEvent,
    getClientFromCell: clientFromCell,
    onLongPress: () => {
      stack.cancelClick();
      setDrag(null);
      setPreviewScene(null);
    },
  });

  // Колесо над картой зумит к курсору и не скроллит страницу. Нативный
  // слушатель с passive:false, потому что React вешает wheel пассивно.
  useEffect(() => {
    const element = containerRef.current;
    if (!element || (readOnly && !wheelZoom)) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const m = metrics();
      if (!m) return;
      onViewChange(zoomAtClient(event, m, view, scene.grid));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [metrics, onViewChange, readOnly, scene.grid, view, wheelZoom]);

  const selectedIds = primitiveIdsOf(selection);
  const selectedTokenIds = tokenIdsOf(selection);
  const selectedPrimitives = scene.primitives.filter((primitive) =>
    selectedIds.includes(primitive.id),
  );
  const singleResizable = singleResizablePrimitive(selectedPrimitives);
  const handlePoints = resizeHandlesFor(singleResizable);

  const finishPolygon = useCallback(
    (points: ScenePoint[] = polyPoints) => {
      // Сервер принимает полигон от трёх точек и линию от двух; клиент не
      // должен создавать заведомо несохраняемую фигуру.
      const minPoints = tool === 'polygon' ? 3 : 2;
      const limited = points.slice(0, SCENE_LIMITS.pointsPerPrimitive);
      if (limited.length < minPoints) return;
      if (scene.primitives.length >= SCENE_LIMITS.primitivesPerScene) return;
      const primitive =
        tool === 'polygon'
          ? makePolygon(limited, role)
          : makePolyline(limited, role);
      setPolyPoints([]);
      setHoverPoint(null);
      onSelect({ kind: 'primitive', ids: [primitive.id] });
      onChange(addPrimitive(scene, primitive));
    },
    [onChange, onSelect, polyPoints, role, scene, tool],
  );

  // Смена инструмента прерывает начатый контур: иначе точки полигона
  // превращались бы в линию (или наоборот) при завершении.
  useEffect(() => {
    setPolyPoints([]);
    setHoverPoint(null);
    clearHover();
  }, [clearHover, tool]);

  useEffect(() => {
    if (polyPoints.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Пока контур активен, поля инспектора остаются рабочими: Enter,
      // Backspace и Escape в них не должны забирать точки контура.
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        finishPolygon();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPolyPoints([]);
        setHoverPoint(null);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setPolyPoints((current) => current.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [finishPolygon, polyPoints.length]);

  const commitLabelEditing = useCallback(
    (value?: string) => {
      if (!labelEditing) return;
      const text = (value ?? labelEditing.text).trim();
      const current = previewScene ?? scene;
      setLabelEditing(null);
      if (text.length === 0) return;
      onChange(updateLabelText(current, labelEditing.id, text));
    },
    [labelEditing, onChange, previewScene, scene],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (event.button === 2 || event.button > 2) return;
    if (
      (event.target as HTMLElement).closest(
        'button, [data-label-editor], [data-shape-editor], [data-scene-context-menu]',
      )
    ) {
      return;
    }
    stack.beginGesture();
    if (
      event.button === 1 ||
      (event.button === 0 && (spacePressed || tool === 'hand'))
    ) {
      setDrag(beginPan(event, view));
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);
    const marqueePoint = clampMarqueePoint(point, scene.grid);

    if (tool === 'marquee') {
      // «Рамка» тянется в любом месте карты, даже поверх фигур и токенов:
      // старт под курсором, без снапа и без выбора объектов под ним.
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'marquee', start: marqueePoint, current: marqueePoint });
      return;
    }

    if (tool === 'select') {
      // Ручки масштаба проверяются раньше фигур: они поверх карты.
      if (singleResizable && handlePoints) {
        for (const corner of ['nw', 'ne', 'se', 'sw'] as ResizeCorner[]) {
          const handle = handlePoints[corner];
          if (
            Math.hypot(point.x - handle.x, point.y - handle.y) <=
            HANDLE_TOLERANCE
          ) {
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({
              kind: 'resize',
              preview: scene,
              primitiveId: singleResizable.id,
              corner,
            });
            setPreviewScene(scene);
            return;
          }
        }
      }

      if (
        stack.pressAt(event, point, snapped, () =>
          contextMenu.armLongPress(event, 'selection'),
        )
      ) {
        return;
      }

      const primitive = primitiveAtPoint(scene, point, 0.2);
      if (primitive) {
        if (event.shiftKey) {
          onSelect(togglePrimitiveInSelection(selection, primitive.id));
          return;
        }
        const inGroup =
          selection !== null &&
          selectionCount(selection) > 1 &&
          selectedIds.includes(primitive.id);
        const nextSelection: SceneSelection = inGroup
          ? selection
          : { kind: 'primitive', ids: [primitive.id] };
        onSelect(nextSelection);
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({
          kind: 'move',
          preview: scene,
          selection: nextSelection,
          start: snapped,
        });
        setPreviewScene(scene);
        contextMenu.armLongPress(event, 'selection');
        return;
      }
      // Пустое место: тянем рамку выделения, а не просто сбрасываем выбор.
      if (!event.shiftKey) onSelect(null);
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'marquee', start: marqueePoint, current: marqueePoint });
      contextMenu.armLongPress(event, 'empty');
      return;
    }

    if (tool === 'rect' || tool === 'ellipse') {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'draw', preview: scene, start: snapped });
      setPreviewScene(scene);
      return;
    }

    if (tool === 'polygon' || tool === 'line') {
      const closePolygon =
        tool === 'polygon' &&
        polyPoints.length >= 3 &&
        Math.hypot(snapped.x - polyPoints[0].x, snapped.y - polyPoints[0].y) <=
          0.5;
      if (closePolygon) {
        finishPolygon();
        return;
      }
      setPolyPoints((current) => {
        if (current.length >= SCENE_LIMITS.pointsPerPrimitive) return current;
        const last = current[current.length - 1];
        if (last && last.x === snapped.x && last.y === snapped.y)
          return current;
        return [...current, snapped];
      });
      setHoverPoint(snapped);
      return;
    }

    if (tool === 'label') {
      if (scene.primitives.length >= SCENE_LIMITS.primitivesPerScene) return;
      const primitive = makeLabel(scene.grid, snapped, t('scenes.toolLabel'), {
        size: labelSize,
        opacity: labelOpacity,
      });
      onChange(addPrimitive(scene, primitive));
      onSelect({ kind: 'primitive', ids: [primitive.id] });
      return;
    }

    if (tool === 'token') {
      if (scene.tokens.length >= SCENE_LIMITS.tokensPerScene) return;
      const token = makeToken(scene.grid, snapped, {
        kind: tokenKind,
        size: tokenSize,
        label: t('scenes.toolToken'),
        // PC без привязки к листу: ручные HP и никаких memberId/characterId.
        showHp: tokenKind === 'pc',
      });
      onChange(addToken(scene, token));
      onSelect({ kind: 'token', id: token.id });
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag?.kind === 'pan') {
      onViewChange(
        clampPanView({
          zoom: view.zoom,
          panX: drag.panX + (event.clientX - drag.startClientX),
          panY: drag.panY + (event.clientY - drag.startClientY),
        }),
      );
      return;
    }
    if (
      contextMenu.longPressPending() &&
      !contextMenu.longPressMoved(event.clientX, event.clientY)
    ) {
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;

    if (polyPoints.length > 0) {
      setHoverPoint(clampScenePoint(point, scene.grid));
    }
    if (!drag) {
      if (!readOnly && tool === 'select') stack.hoverAt(point);
      return;
    }

    if (drag.kind === 'token') {
      // Тянем токен за точку захвата, а не за левый верхний угол: иначе
      // токен «прыгает» под курсор при первом же движении.
      const target = clampScenePoint(point, scene.grid);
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

    if (drag.kind === 'move') {
      const target = clampScenePoint(point, scene.grid);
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

    if (drag.kind === 'resize') {
      setPreviewScene(
        resizePrimitiveInGrid(
          drag.preview,
          drag.primitiveId,
          drag.corner,
          point,
        ),
      );
      return;
    }

    const factory = tool === 'ellipse' ? makeEllipse : makeRect;
    const shape = factory(drag.preview.grid, drag.start, point, role);
    if (!shape) {
      setPreviewScene(drag.preview);
      return;
    }
    setPreviewScene(addPrimitive(drag.preview, shape));
  };

  const finishDrag = (event?: React.PointerEvent<HTMLDivElement>) => {
    contextMenu.cancelLongPress();
    if (!drag) return;
    if (drag.kind === 'pan') {
      stack.cancelClick();
      setDrag(null);
      return;
    }
    if (drag.kind === 'marquee') {
      // В «Выборе» рамка по-прежнему заменяет выделение; в «Рамке» Shift
      // добавляет попавшее к текущему, Alt — вычитает, без них — заменяет.
      onSelect(
        resolveMarqueeSelection(
          scene,
          selection,
          drag,
          tool === 'marquee' ? event : undefined,
        ),
      );
      setDrag(null);
      return;
    }
    const next = previewScene;
    const moved = Boolean(
      next && next !== drag.preview && !sameSceneContent(drag.preview, next),
    );
    setDrag(null);
    setPreviewScene(null);
    if (moved && next) onChange(next);
    // Клик без сдвига по сетке перебирает стопку под курсором; у фигур и
    // рисования кандидата нет, поэтому finish для них ничего не делает.
    else if (!moved) stack.finish(false);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (tool === 'polygon' || tool === 'line') {
      // Двойной клик завершает контур; недостающие точки не создают
      // вырожденную фигуру, а остаются в наборе до следующего клика.
      finishPolygon();
      return;
    }
    if (tool !== 'select') return;
    const point = pointFromEvent(event);
    if (!point) return;
    const primitive = primitiveAtPoint(scene, point, 0.2);
    if (!primitive) return;
    onSelect({ kind: 'primitive', ids: [primitive.id] });
    if (primitive.kind === 'label') {
      setLabelEditing({
        id: primitive.id,
        text: primitive.text,
        ...clientFromCell({ x: primitive.x, y: primitive.y }),
      });
      return;
    }
    if (primitive.kind !== 'rect' && primitive.kind !== 'ellipse') return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setShapeEditing({
      id: primitive.id,
      left: Math.max(
        8,
        Math.min(event.clientX - rect.left + 8, rect.width - 250),
      ),
      top: Math.max(
        8,
        Math.min(event.clientY - rect.top + 8, rect.height - 150),
      ),
    });
  };

  const previewPolygon =
    polyPoints.length > 0
      ? tool === 'polygon'
        ? makePolygon(
            hoverPoint ? [...polyPoints, hoverPoint] : polyPoints,
            role,
          )
        : makePolyline(
            hoverPoint ? [...polyPoints, hoverPoint] : polyPoints,
            role,
          )
      : null;

  const shapeTarget = shapeEditing
    ? scene.primitives.find((primitive) => primitive.id === shapeEditing.id)
    : null;

  const rendered = previewScene ?? scene;
  const shown = previewPolygon
    ? { ...rendered, primitives: [...rendered.primitives, previewPolygon] }
    : rendered;
  // В read-only просмотре (allowlist-вид игрока) используется готовая модель:
  // она несёт цвет PC и HP-кольца, которых в SceneRecord нет. Редактор и
  // превью жеста по-прежнему собирают модель из текущего черновика.
  const renderScene = useMemo(
    () =>
      readOnly && renderModel
        ? renderModel
        : toRenderModelFromRecord(shown, memberColors),
    [memberColors, readOnly, renderModel, shown],
  );

  const resizeHandlePoints = handlePointList(handlePoints);

  const openGeometryEditor = useCallback(() => {
    const primitive = singleResizable;
    if (
      !primitive ||
      (primitive.kind !== 'rect' && primitive.kind !== 'ellipse')
    ) {
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const bounds = primitiveBounds(primitive);
    const anchor = clientFromCell({ x: bounds.x + bounds.w, y: bounds.y });
    setShapeEditing({
      id: primitive.id,
      left: Math.min(
        Math.max(8, anchor.left + 8),
        Math.max(8, rect.width - 250),
      ),
      top: Math.min(Math.max(8, anchor.top), Math.max(8, rect.height - 150)),
    });
  }, [clientFromCell, singleResizable]);

  const openLabelEditor = useCallback(() => {
    const primitive =
      selectedPrimitives.length === 1 ? selectedPrimitives[0] : null;
    if (!primitive || primitive.kind !== 'label') return;
    setLabelEditing({
      id: primitive.id,
      text: primitive.text,
      ...clientFromCell({ x: primitive.x, y: primitive.y }),
    });
  }, [clientFromCell, selectedPrimitives]);

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      data-polygon-active={polyPoints.length > 0 ? 'true' : undefined}
      data-occlusion-mode={occlusionMode}
      role="application"
      style={{
        backgroundColor:
          scene.background === 'paper'
            ? SCENE_PALETTE.paperBase
            : scene.background === 'stone-dark'
              ? SCENE_PALETTE.mapBase
              : undefined,
      }}
      aria-label={t('scenes.sceneSection')}
      className={cn(
        'relative h-full w-full touch-none overflow-hidden rounded-lg',
        readOnly && !wheelZoom && 'pointer-events-none',
        (tool === 'hand' || spacePressed) &&
          (drag?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'),
        tool === 'marquee' && !spacePressed && 'cursor-crosshair',
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={() => {
        stack.cancelClick();
        finishDrag();
      }}
      onPointerLeave={(event) => {
        contextMenu.cancelLongPress();
        stack.cancelClick();
        clearHover();
        if (event.buttons === 0) finishDrag();
      }}
      onAuxClick={(event) => event.preventDefault()}
      onContextMenu={contextMenu.handleContextMenu}
      onDoubleClick={handleDoubleClick}
      onDragStart={(event) => {
        // Двойной клик по карте может выделить текст (подпись, мини-панель
        // фигуры); следующий drag превращался бы в нативный drag текста и
        // отменял указатель (pointercancel), ломая рамку выделения. В полях
        // ввода выделение и перетаскивание текста оставляем как есть.
        if (!(event.target as HTMLElement).closest('input, textarea')) {
          event.preventDefault();
        }
      }}
    >
      <div
        className="absolute"
        style={{
          inset: CANVAS_PADDING,
          transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
          transformOrigin: 'center',
        }}
      >
        <SceneSvg
          scene={renderScene}
          selectedPrimitiveIds={selectedIds}
          selectedTokenIds={selectedTokenIds}
          resizeHandles={readOnly ? undefined : resizeHandlePoints}
          hoveredTokenId={readOnly ? null : stack.hoveredTokenId}
          occlusionMode={occlusionMode}
        />
        {drag?.kind === 'marquee' ? (
          <SceneMarqueeRect drag={drag} grid={scene.grid} />
        ) : null}
      </div>
      {!readOnly && overlayMetrics ? (
        <div className="pointer-events-none absolute inset-0 z-10">
          <ScenePortalMarkers
            portals={scene.portals}
            targetNames={portalTargetNames ?? {}}
            positionOf={(portal) =>
              portalMarkerPosition(
                { x: portal.x, y: portal.y },
                overlayMetrics,
                view,
              )
            }
          />
        </div>
      ) : null}
      {contextMenu.triggerPosition ? (
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          data-scene-context-menu-trigger
          data-testid="scene-context-menu-trigger"
          aria-label={t('scenes.moreActions')}
          aria-haspopup="menu"
          aria-expanded={contextMenu.menu !== null}
          className="absolute z-20 shadow"
          style={{
            left: contextMenu.triggerPosition.left,
            top: contextMenu.triggerPosition.top,
          }}
          onClick={contextMenu.handleTriggerClick}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </Button>
      ) : null}
      {labelEditing ? (
        <SceneLabelEditor
          editing={labelEditing}
          onTextChange={(text) =>
            setLabelEditing((current) =>
              current ? { ...current, text } : current,
            )
          }
          onCommit={() => commitLabelEditing()}
          onCancel={() => setLabelEditing(null)}
        />
      ) : null}
      {shapeEditing &&
      shapeTarget &&
      (shapeTarget.kind === 'rect' || shapeTarget.kind === 'ellipse') ? (
        <SceneShapeEditor
          editing={shapeEditing}
          target={shapeTarget}
          scene={scene}
          onChange={onChange}
          onClose={() => setShapeEditing(null)}
        />
      ) : null}
      <SceneCanvasHint
        readOnly={readOnly}
        grid={scene.grid}
        polygonActive={polyPoints.length > 0}
        tool={tool}
        minPointsReached={polyPoints.length >= (tool === 'polygon' ? 3 : 2)}
        onDone={finishPolygon}
      />
      {contextMenu.menu ? (
        <SceneContextMenu
          scene={scene}
          selection={selection}
          target={contextMenu.menu.target}
          position={contextMenu.menu.position}
          onClose={contextMenu.closeMenu}
          onChange={onChange}
          onDuplicate={onDuplicateSelection}
          onDeleteSelection={onDeleteSelection}
          onMoveLayer={onMoveSelectionLayer}
          onApplyRole={onApplySelectionRole}
          onOpenPanel={onOpenPanel}
          onClearSelection={onClearSelection}
          onFitView={onFitView}
          onEditGeometry={openGeometryEditor}
          onEditLabel={openLabelEditor}
        />
      ) : null}
    </div>
  );
}

/**
 * ─── LANDMARK: SCENE CANVAS ENTRY ─────────────────────────────────────────
 * `SceneCanvas` — единственная точка входа для карты: `runMode` делегирует в
 * `SceneRunCanvas` (геометрия заблокирована, токены и переходы live), иначе
 * работает редактор. Просмотрщик и превью по-прежнему получают `readOnly`,
 * а не run-режим.
 */
export function SceneCanvas(props: SceneCanvasProps) {
  return props.runMode ? (
    <SceneRunCanvas {...props} />
  ) : (
    <SceneEditCanvas {...props} />
  );
}
