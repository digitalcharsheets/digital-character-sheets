'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  beginPan,
  useSpacePan,
} from '@/components/scene/scene-canvas-gestures';
import {
  CANVAS_PADDING,
  canvasMetrics,
  cellPointFromClient,
  clampPan,
  portalMarkerPosition,
  tokenHitTolerance,
  useCanvasMetrics,
  zoomAtClient,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { useSceneMemberVitals } from '@/components/scene/scene-member-vitals';
import { ScenePortalMarkers } from '@/components/scene/scene-portal-markers';
import { SceneSvg } from '@/components/scene/scene-svg';
import { sameSceneContent } from '@/components/scene/scene-token-drag';
import { useTokenStackGesture } from '@/components/scene/scene-token-stack';
import {
  useOcclusionMode,
  type OcclusionMode,
} from '@/components/scene/use-occlusion-mode';
import { useTranslation } from '@/context/language-context';
import {
  clampMarqueePoint,
  clampScenePoint,
  moveToken,
  SCENE_PALETTE,
  tokenIdsOf,
  toRenderModelFromRecord,
  translateSelectionInGrid,
  type ScenePoint,
  type ScenePortal,
  type SceneRecord,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE RUN CANVAS ───────────────────────────────────────────
 * Канвас экрана ведения: геометрия и примитивы — только фон, интерактивны
 * исключительно токены. Выбор, Shift-выбор нескольких токенов и перетаскивание
 * с привязкой к сетке живут здесь; клик по пустому месту снимает выделение и
 * начинает панораму (на планшете нет средней кнопки и пробела). Колесо зумит к
 * курсору, пробел/средняя кнопка — панорама. Подсказка под картой на планшете
 * (`scenes.runCanvasHintTablet`) называет именно эти жесты, а не клавиатурные.
 *
 * Отдельный компонент, а не ветка внутри редакторского `SceneCanvas`: так
 * run-режим физически не умеет нарисовать, подвинуть или удалить фигуру, и
 * редакторский жест не обрастает условиями. `SceneCanvas` с `runMode`
 * делегирует сюда; `readOnly` (телефон) выключает и токены, и маркеры.
 */
export interface SceneRunCanvasProps {
  scene: SceneRecord;
  selection: SceneSelection;
  view: SceneView;
  readOnly?: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
  onViewChange: (view: SceneView) => void;
  memberColors?: Record<string, string>;
  /** Режим перекрытий устройства; без пропа читается общий localStorage. */
  occlusionMode?: OcclusionMode;
  /** id сцены → название для подписи перехода без собственного label. */
  portalTargetNames?: Record<string, string>;
  onPortalActivate?: (portal: ScenePortal) => void;
}

type RunDrag =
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
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      panX: number;
      panY: number;
    };

export function SceneRunCanvas({
  scene,
  selection,
  view,
  readOnly = false,
  onChange,
  onSelect,
  onViewChange,
  memberColors,
  occlusionMode: explicitOcclusionMode,
  portalTargetNames,
  onPortalActivate,
}: SceneRunCanvasProps) {
  const { t } = useTranslation();
  const memberVitals = useSceneMemberVitals();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<RunDrag | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  // Зеркало preview для pointerup: быстрый тач-жест может завершиться до
  // того, как React применит последний setState, и тогда терялся бы сдвиг.
  const previewRef = useRef<SceneRecord | null>(null);
  const setPreview = useCallback((next: SceneRecord | null) => {
    previewRef.current = next;
    setPreviewScene(next);
  }, []);
  const spacePressed = useSpacePan(!readOnly);
  const { mode: localOcclusionMode } = useOcclusionMode();
  const occlusionMode = explicitOcclusionMode ?? localOcclusionMode;
  // Hover верхнего токена и перебор стопки на чистом клике; drag тянет
  // выбранный токен, если он в стопке, и не перебирает её.
  const stack = useTokenStackGesture({
    scene,
    selection,
    onSelect,
    setDrag,
    setPreviewScene: setPreview,
  });

  const metrics = useCallback(
    () => canvasMetrics(containerRef.current, scene.grid),
    [scene.grid],
  );
  // Метрики для оверлея переходов: позиция маркера в координатах контейнера
  // (вписывание + зум + панорама), чтобы подпись не уезжала за край карты.
  const overlayMetrics = useCanvasMetrics(containerRef, scene.grid);

  const pointFromEvent = useCallback(
    (event: { clientX: number; clientY: number }): ScenePoint | null =>
      cellPointFromClient(event, metrics(), view),
    [metrics, view],
  );

  // Колесо над картой зумит к курсору и не скроллит страницу. Нативный
  // слушатель с passive:false, потому что React вешает wheel пассивно.
  useEffect(() => {
    const element = containerRef.current;
    if (!element || readOnly) return;
    const onWheel = (event: WheelEvent) => {
      const m = metrics();
      if (!m) return;
      event.preventDefault();
      onViewChange(zoomAtClient(event, m, view, scene.grid));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [metrics, onViewChange, readOnly, scene.grid, view]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (event.button === 2 || event.button > 2) return;
    if ((event.target as HTMLElement).closest('button, [data-portal-marker]')) {
      return;
    }
    stack.beginGesture();
    if (event.button === 1 || (event.button === 0 && spacePressed)) {
      setDrag(beginPan(event, view));
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);
    const tolerance = tokenHitTolerance(event.pointerType, metrics(), view);
    if (stack.pressAt(event, point, snapped, undefined, tolerance)) return;

    // Пустое место: снимаем выделение и панорамируем карту тем же жестом.
    // На планшете это основной способ подвинуть поле без средней кнопки.
    if (!event.shiftKey) onSelect(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      kind: 'pan',
      startClientX: event.clientX,
      startClientY: event.clientY,
      panX: view.panX,
      panY: view.panY,
    });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) {
      // Hover — только когда нет жеста: во время drag/pan подсветка не нужна,
      // а read-only канвас не должен реагировать на наведение.
      if (!readOnly) stack.hoverAt(pointFromEvent(event));
      return;
    }
    if (drag.kind === 'pan') {
      onViewChange(
        clampPan(
          {
            zoom: view.zoom,
            panX: drag.panX + (event.clientX - drag.startClientX),
            panY: drag.panY + (event.clientY - drag.startClientY),
          },
          metrics(),
          scene.grid,
        ),
      );
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    // Сырая цель: moveToken снапит токен на 0.25 и обойдёт стены; группа
    // токенов — шаг 0.25, смешанный набор — 0.5 (внутри translateSelection).
    const target = clampMarqueePoint(point, scene.grid);
    stack.noteMove(target);
    if (drag.kind === 'token') {
      // Тянем токен за точку захвата, а не за левый верхний угол: иначе
      // токен «прыгает» под курсор при первом же движении.
      setPreview(
        moveToken(drag.preview, drag.tokenId, {
          x: drag.tokenX + (target.x - drag.start.x),
          y: drag.tokenY + (target.y - drag.start.y),
        }),
      );
      return;
    }
    setPreview(
      translateSelectionInGrid(
        drag.preview,
        drag.selection,
        target.x - drag.start.x,
        target.y - drag.start.y,
      ),
    );
  };

  const finishDrag = () => {
    if (!drag) return;
    if (drag.kind === 'pan') {
      stack.cancelClick();
      setDrag(null);
      return;
    }
    const next = previewRef.current ?? previewScene;
    const moved = Boolean(
      next && next !== drag.preview && !sameSceneContent(drag.preview, next),
    );
    setDrag(null);
    setPreview(null);
    if (moved && next) onChange(next);
    else if (!moved) stack.finish(false);
  };

  const rendered = previewScene ?? scene;
  const renderScene = useMemo(
    () => toRenderModelFromRecord(rendered, memberColors, memberVitals),
    [rendered, memberColors, memberVitals],
  );
  const selectedTokenIds = readOnly ? [] : tokenIdsOf(selection);

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      data-run-mode="true"
      data-occlusion-mode={occlusionMode}
      role="application"
      aria-label={`${t('scenes.runMap')}: ${scene.name}`}
      style={{
        backgroundColor:
          scene.background === 'paper'
            ? SCENE_PALETTE.paperBase
            : scene.background === 'stone-dark'
              ? SCENE_PALETTE.mapBase
              : undefined,
      }}
      className={cn(
        'relative h-full w-full touch-none overflow-hidden rounded-lg select-none',
        readOnly && 'pointer-events-none',
        (spacePressed || drag?.kind === 'pan') &&
          (drag?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'),
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={() => {
        stack.cancelClick();
        finishDrag();
      }}
      onPointerLeave={(event) => {
        stack.cancelClick();
        stack.clearHover();
        if (event.buttons === 0) finishDrag();
      }}
      onAuxClick={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
      onDoubleClick={(event) => event.preventDefault()}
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
          selectedTokenIds={selectedTokenIds}
          turnTokenId={rendered.initiative?.turnTokenId ?? null}
          hoveredTokenId={stack.hoveredTokenId}
          occlusionMode={occlusionMode}
        />
      </div>
      {overlayMetrics ? (
        <div className="pointer-events-none absolute inset-0 z-10">
          <ScenePortalMarkers
            portals={rendered.portals}
            targetNames={portalTargetNames ?? {}}
            positionOf={(portal) =>
              portalMarkerPosition(
                { x: portal.x, y: portal.y },
                overlayMetrics,
                view,
              )
            }
            interactive={!readOnly}
            onActivate={onPortalActivate}
          />
        </div>
      ) : null}
    </div>
  );
}
