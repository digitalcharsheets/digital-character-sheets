'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MoreHorizontal } from 'lucide-react';

import {
  beginPan,
  handleCanvasDoubleClick,
  moveCanvasDrag,
  useSpacePan,
  useTransformEscape,
} from '@/components/scene/scene-canvas-gestures';
import {
  handleToleranceFor,
  hitTransformHandle,
  transformOverlayFor,
} from '@/components/scene/scene-canvas-handles';
import {
  CANVAS_PADDING,
  canvasMetrics,
  cellPointFromClient,
  clientFromCellPoint,
  portalMarkerPosition,
  tokenHitTolerance,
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
import {
  beginTransformDrag,
  finishTransformDrag,
  isTransformDrag,
} from '@/components/scene/scene-canvas-transform';
import {
  beginReadOnlyPan,
  panViewFromDrag,
  READ_ONLY_PAN_MIN_ZOOM,
  useClampedSceneView,
  zeroPanAtFit,
} from '@/components/scene/scene-canvas-view';
import { SceneContextMenu } from '@/components/scene/scene-context-menu';
import { SceneContourOverlay } from '@/components/scene/scene-contour-overlay';
import type {
  SceneCanvasProps,
  SceneDragState,
  SceneSelection,
} from '@/components/scene/scene-editor-types';
import {
  primitiveClickSelection,
  resolveGroupedMarqueeSelection,
  toggleGroupInSelection,
} from '@/components/scene/scene-group-selection';
import { SceneKnifeLine } from '@/components/scene/scene-knife-line';
import { SceneMarqueeRect } from '@/components/scene/scene-marquee-rect';
import { ScenePortalMarkers } from '@/components/scene/scene-portal-markers';
import { SceneRunCanvas } from '@/components/scene/scene-run-canvas';
import { SceneSvg } from '@/components/scene/scene-svg';
import { sameSceneContent } from '@/components/scene/scene-token-drag';
import { expandSelectionToSelectedTokenGroups } from '@/components/scene/scene-token-group-selection';
import { useTokenStackGesture } from '@/components/scene/scene-token-stack';
import { SceneVertexOverlay } from '@/components/scene/scene-vertex-overlay';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useSceneContextMenu } from '@/components/scene/use-scene-context-menu';
import {
  isContourTool,
  useSceneContourTool,
} from '@/components/scene/use-scene-contour-tool';
import { useSceneVertexEdit } from '@/components/scene/use-scene-vertex-edit';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import {
  addPrimitive,
  addToken,
  clampMarqueePoint,
  clampScenePoint,
  hasTransformMatrix,
  makeLabel,
  makeToken,
  primitiveAtPoint,
  primitiveBounds,
  primitiveIdsOf,
  SCENE_LIMITS,
  SCENE_PALETTE,
  selectionCount,
  tokenIdsOf,
  toRenderModelFromRecord,
  updateLabelText,
  type ScenePoint,
  type SceneRecord,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE CANVAS ───────────────────────────────────────────────
 * Канвас редактора: та же векторная карта, что на экране игроков, плюс
 * указатель. Превью протяжки и перетаскивания живёт локально, а `onChange`
 * вызывается один раз по завершении жеста — иначе undo-стек получал бы по
 * кадру на каждое движение мыши.
 *
 * Прямоугольник и эллипс рисуются протяжкой, полигон, линия и кривая —
 * кликами (Enter/двойной клик завершает, Escape отменяет, Backspace убирает
 * точку). Нож тянет линию разреза по сырым мировым координатам и режет
 * замкнутые фигуры. Клик по участнику группы выбирает её целиком, Ctrl/Cmd —
 * только элемент; Shift+клик переключает группу. Выбранная фигура тянется
 * целиком; у одиночной фигуры вне группы и у полной группы появляется
 * ориентированная рамка с четырьмя угловыми ручками и ручкой поворота
 * (только инструмент «Выбор»), у остальных выделений — прежняя рамка без
 * ручек. Роль поверхности приходит из тулбара: геометрия и смысл разделены.
 *
 * Координаты считаются с учётом `preserveAspectRatio: meet`: карта
 * вписывается в контейнер с полями, и без поправки на letterbox токен прыгал
 * бы мимо курсора. Текст SVG не перехватывает указатель (см. `SceneSvg`),
 * поэтому подписи не выделяются при перетаскивании.
 */

function SceneEditCanvas({
  scene,
  tool = 'select',
  role = 'floor',
  selection,
  view,
  readOnly = false,
  wheelZoom = false,
  panOnDrag = false,
  fit = 'grid',
  onChange,
  onSelect,
  onViewChange,
  memberColors,
  occlusionMode: explicitOcclusionMode,
  renderModel,
  onDuplicateSelection,
  onDeleteSelection,
  onGroupSelection,
  onUngroupSelection,
  onMoveSelectionLayer,
  onApplySelectionRole,
  onOpenPanel,
  onClearSelection,
  onFitView,
  labelSize = 1,
  labelOpacity = 1,
  tokenKind = 'enemy',
  tokenSize = 1,
  curveClosed = true,
  onKnife,
  portalTargetNames,
}: SceneCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<SceneDragState | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  const [labelEditing, setLabelEditing] = useState<LabelEditing | null>(null);
  const [shapeEditing, setShapeEditing] = useState<ShapeEditing | null>(null);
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
  // Escape во время поворота/масштаба отменяет жест до шорткатов редактора:
  // иначе Esc снял бы выделение или закрыл редактор посреди жеста.
  useTransformEscape(isTransformDrag(drag), () => {
    stack.cancelClick();
    setDrag(null);
    setPreviewScene(null);
  });
  // Полигон, линия и кривая: точки, превью и клавиатура контура живут в
  // отдельном хуке, чтобы канвас оставался в бюджете строк.
  const contour = useSceneContourTool({
    tool,
    scene,
    role,
    curveClosed,
    onChange,
    onSelect,
  });

  // Геометрия канваса вынесена в `scene-canvas-math`: те же формулы нужны
  // run-канвасу, и расхождение координат сдвигало бы токен мимо курсора.
  const metrics = useCallback(
    () => canvasMetrics(containerRef.current, scene.grid),
    [scene.grid],
  );
  // Метрики для оверлея переходов: маркеры позиционируются в координатах
  // контейнера, поэтому не обрезаются о край карты и не плывут при зуме.
  const overlayMetrics = useCanvasMetrics(containerRef, scene.grid);

  // Восстановленная из хранилища панорама поджимается, как только контейнер
  // измерен; пока метрик нет (нулевой/скрытый контейнер), вид остаётся как есть.
  useClampedSceneView({
    containerRef,
    overlayMetrics,
    grid: scene.grid,
    sceneId: scene.id,
    view,
    onViewChange,
  });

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

  const contextMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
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
    triggerRef: contextMenuTriggerRef,
  });
  // Ручки вершин и их жесты: выбранная ручка, drag с превью, клавиатура и
  // колбэки контекстного меню. Канвас только подключает хук.
  const vertex = useSceneVertexEdit({
    scene,
    selection,
    tool,
    readOnly,
    view,
    getMetrics: metrics,
    worldPoint: contextMenu.menu?.point ?? null,
    onChange,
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
      const next = zoomAtClient(event, m, view, scene.grid);
      onViewChange(readOnly && panOnDrag ? zeroPanAtFit(next) : next);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [metrics, onViewChange, readOnly, panOnDrag, scene.grid, view, wheelZoom]);

  const selectedIds = primitiveIdsOf(selection);
  const selectedTokenIds = tokenIdsOf(selection);
  const selectedPrimitives = scene.primitives.filter((primitive) =>
    selectedIds.includes(primitive.id),
  );
  // Рамка/ручки — только «Выбор» и не read-only; цель — одиночная фигура вне
  // группы или полная группа. Для pointerdown берём состояние от исходной
  // сцены, для рендера — от показанной (во время жеста это превью).
  const gestureOverlay = transformOverlayFor(scene, selection, {
    tool,
    readOnly,
  });

  // Смена инструмента прерывает начатый контур (внутри хука) и снимает
  // hover токена: подсветка не должна переезжать в другой инструмент.
  useEffect(() => {
    clearHover();
  }, [clearHover, tool]);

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
    if (readOnly) {
      const pan = beginReadOnlyPan(event, view, panOnDrag);
      if (pan) setDrag(pan);
      return;
    }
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

    if (tool === 'knife') {
      // Нож — такой же жест по канвасу, как рамка: сырые мировые координаты
      // (без снапа), объекты под курсором не выбираются и не двигаются.
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'knife', start: marqueePoint, current: marqueePoint });
      return;
    }

    if (tool === 'select') {
      // Ручки вершин приоритетнее тела и ручек рамки (у vertex-видов рамки
      // нет); клик мимо ручки снимает выбор ручки, но не выделение фигуры.
      if (vertex.beginPointer(event, point)) return;
      vertex.clearSelection();
      // Ручки рамки проверяются раньше фигур: они поверх карты, а поворот
      // приоритетнее углов; тач получает увеличенный допуск нажатия.
      if (gestureOverlay) {
        const handle = hitTransformHandle(
          gestureOverlay.frame,
          point,
          handleToleranceFor(event.pointerType),
        );
        if (handle) {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag(
            beginTransformDrag(
              scene,
              gestureOverlay.target,
              gestureOverlay.frame,
              point,
              handle,
            ),
          );
          setPreviewScene(scene);
          return;
        }
      }

      // Тач/перо: палец шире токена — допускаем касание рядом с кружком.
      const tokenTolerance = tokenHitTolerance(
        event.pointerType,
        metrics(),
        view,
      );
      if (
        stack.pressAt(
          event,
          point,
          snapped,
          () => contextMenu.armLongPress(event, 'selection'),
          tokenTolerance,
        )
      ) {
        return;
      }

      const primitive = primitiveAtPoint(scene, point, 0.2);
      if (primitive) {
        // Ctrl/Cmd — одиночный элемент (в т.ч. участник группы); Shift
        // переключает группу целиком (Ctrl+Shift — участника); обычный клик
        // выбирает группу, но не сужает уже собранное множественное
        // выделение, чтобы drag тянул его целиком.
        const single = event.ctrlKey || event.metaKey;
        if (event.shiftKey) {
          onSelect(
            toggleGroupInSelection(scene, selection, primitive.id, single),
          );
          return;
        }
        const inGroup =
          selection !== null &&
          selectionCount(selection) > 1 &&
          selectedIds.includes(primitive.id);
        const nextSelection: SceneSelection = single
          ? primitiveClickSelection(scene, primitive.id, true)
          : inGroup
            ? selection
            : primitiveClickSelection(scene, primitive.id);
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

    if (isContourTool(tool)) {
      contour.addPoint(snapped);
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
      // Токен ставится по четверть-сетке (0.25), поэтому берём сырую точку
      // курсора, а не полуклеточный снап фигур.
      const token = makeToken(scene.grid, point, {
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
      onViewChange(panViewFromDrag(drag, event, view, metrics(), scene.grid));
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
    if (vertex.moveDrag(point)) return;

    if (contour.active) {
      contour.setHoverPoint(clampScenePoint(point, scene.grid));
    }
    if (!drag) {
      if (!readOnly && tool === 'select') stack.hoverAt(point);
      return;
    }

    moveCanvasDrag(event, drag, point, {
      scene,
      tool,
      role,
      stack,
      setDrag,
      setPreviewScene,
    });
  };

  const finishDrag = (
    event?: React.PointerEvent<HTMLDivElement>,
    cancelled = false,
  ) => {
    contextMenu.cancelLongPress();
    if (vertex.finishDrag(cancelled)) return;
    if (!drag) return;
    if (drag.kind === 'pan') {
      stack.cancelClick();
      setDrag(null);
      return;
    }
    if (drag.kind === 'knife') {
      const { start, current } = drag;
      setDrag(null);
      // Отменённый указатель (pointercancel) разрез не применяет; клик без
      // протяжки не режет: иначе промах ножом давал бы тост.
      if (
        !cancelled &&
        Math.hypot(current.x - start.x, current.y - start.y) >= 0.1
      ) {
        onKnife?.(start, current);
      }
      return;
    }
    if (drag.kind === 'marquee') {
      // В «Выборе» рамка по-прежнему заменяет выделение; в «Рамке» Shift
      // добавляет попавшее к текущему, Alt — вычитает, без них — заменяет.
      // Попавший участник группы расширяется до группы до union/subtract.
      onSelect(
        resolveGroupedMarqueeSelection(
          scene,
          selection,
          drag,
          tool === 'marquee' ? event : undefined,
        ),
      );
      setDrag(null);
      return;
    }
    if (isTransformDrag(drag)) {
      // Один onChange на жест — только если сцена реально изменилась; отмена
      // (Escape/pointercancel) не пишет ничего, поэтому undo-шага нет.
      const next = cancelled ? null : finishTransformDrag(drag, previewScene);
      setDrag(null);
      setPreviewScene(null);
      if (next) onChange(next);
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

  // Двойной клик по канвасу/подписи не должен начинать нативное выделение
  // текста: иначе мини-панель фигуры открывается с синим highlight. Поля
  // ввода, панели и кнопки не трогаем — в них выделение и фокус штатные.
  const keepsTextSelection = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    target.closest(
      'input, textarea, [contenteditable="true"], button, [data-shape-editor], [data-label-editor], [data-scene-context-menu]',
    ) !== null;

  const handleCanvasMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || event.detail < 2 || keepsTextSelection(event.target)) {
      return;
    }
    // Второй клик двойного клика: гасим старт выделения ещё до dblclick.
    event.preventDefault();
    window.getSelection?.()?.removeAllRanges();
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    handleCanvasDoubleClick(event, {
      readOnly,
      tool,
      scene,
      pointFromEvent,
      clientFromCell,
      containerElement: containerRef.current,
      finishContour: contour.finish,
      onSelect,
      setLabelEditing,
      setShapeEditing,
      onVertexAdd: vertex.addAtPoint,
    });
    if (readOnly || keepsTextSelection(event.target)) return;
    // Страховка, если выделение успело начаться до открытия панели: снимаем
    // range и не даём браузеру выделить слово дефолтным действием dblclick.
    event.preventDefault();
    window.getSelection?.()?.removeAllRanges();
  };

  const previewPolygon = contour.preview;

  const shapeTarget = shapeEditing
    ? scene.primitives.find((primitive) => primitive.id === shapeEditing.id)
    : null;

  const rendered = vertex.preview ?? previewScene ?? scene;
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

  // Рамка и ручки для отрисовки идут от показанной сцены, чтобы во время
  // поворота/масштаба/переноса следовать за превью, а не за исходником.
  const shownOverlay = transformOverlayFor(shown, selection, {
    tool,
    readOnly,
  });
  const transformOverlay = shownOverlay
    ? {
        frame: shownOverlay.frame,
        ids: shownOverlay.ids,
        rotateLabel: t('scenes.rotateHandle'),
        angle: drag && isTransformDrag(drag) ? drag.angle : undefined,
      }
    : null;

  const openGeometryEditor = useCallback(() => {
    const target = gestureOverlay?.target;
    const primitive = target?.kind === 'single' ? target.primitive : null;
    if (
      !primitive ||
      hasTransformMatrix(primitive) ||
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
  }, [clientFromCell, gestureOverlay]);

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
      data-pan={`${view.panX},${view.panY}`}
      data-zoom={view.zoom}
      data-polygon-active={contour.active ? 'true' : undefined}
      data-occlusion-mode={occlusionMode}
      data-fit={fit === 'content' ? 'content' : undefined}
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
        readOnly && !wheelZoom && !panOnDrag && 'pointer-events-none',
        (tool === 'hand' ||
          spacePressed ||
          (readOnly && panOnDrag && view.zoom > READ_ONLY_PAN_MIN_ZOOM)) &&
          (drag?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'),
        (tool === 'marquee' || tool === 'knife' || tool === 'curve') &&
          !spacePressed &&
          'cursor-crosshair',
      )}
      onPointerDown={handlePointerDown}
      onMouseDown={handleCanvasMouseDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={() => {
        stack.cancelClick();
        finishDrag(undefined, true);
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
        // Нативный drag выделенного текста поверх карты отменял бы указатель
        // (pointercancel) и ломал рамку выделения; в полях ввода
        // перетаскивание текста оставляем как есть.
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
          transformOverlay={transformOverlay}
          hoveredTokenId={readOnly ? null : stack.hoveredTokenId}
          occlusionMode={occlusionMode}
          fit={fit}
        />
        {drag?.kind === 'marquee' ? (
          <SceneMarqueeRect
            drag={drag}
            grid={scene.grid}
            metrics={overlayMetrics}
          />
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
          {vertex.overlayProps ? (
            <SceneVertexOverlay
              {...vertex.overlayProps}
              positionOf={clientFromCell}
            />
          ) : null}
          {contour.active ? (
            <SceneContourOverlay
              points={contour.points}
              hoverPoint={contour.hoverPoint}
              positionOf={clientFromCell}
              closed={tool === 'polygon' || (tool === 'curve' && curveClosed)}
            />
          ) : null}
          {drag?.kind === 'knife' ? (
            <SceneKnifeLine drag={drag} positionOf={clientFromCell} />
          ) : null}
        </div>
      ) : null}
      {contextMenu.triggerPosition ? (
        <Button
          ref={contextMenuTriggerRef}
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
        polygonActive={contour.active}
        tool={tool}
        minPointsReached={contour.minPointsReached}
        onDone={contour.finish}
        vertexHint={vertex.hint}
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
          onGroup={onGroupSelection}
          onUngroup={onUngroupSelection}
          onSelectGroup={() =>
            onSelect(expandSelectionToSelectedTokenGroups(scene, selection))
          }
          onMoveLayer={onMoveSelectionLayer}
          onApplyRole={onApplySelectionRole}
          onOpenPanel={onOpenPanel}
          onClearSelection={onClearSelection}
          onFitView={onFitView}
          onEditGeometry={openGeometryEditor}
          onEditLabel={openLabelEditor}
          {...vertex.menuProps}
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
