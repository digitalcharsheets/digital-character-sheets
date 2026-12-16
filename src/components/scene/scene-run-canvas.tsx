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
  useCanvasMetrics,
  zoomAtClient,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { ScenePortalMarkers } from '@/components/scene/scene-portal-markers';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  pressToken,
  sameSceneContent,
} from '@/components/scene/scene-token-drag';
import { useTranslation } from '@/context/language-context';
import {
  clampScenePoint,
  moveToken,
  SCENE_PALETTE,
  tokenAtPoint,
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
 * курсору, пробел/средняя кнопка — панорама.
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
  portalTargetNames,
  onPortalActivate,
}: SceneRunCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<RunDrag | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);
  const spacePressed = useSpacePan(!readOnly);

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
    if (event.button === 1 || (event.button === 0 && spacePressed)) {
      setDrag(beginPan(event, view));
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);
    const token = tokenAtPoint(scene, point);

    if (token) {
      pressToken({
        event,
        scene,
        selection,
        token,
        snapped,
        onSelect,
        setDrag,
        setPreviewScene,
      });
      return;
    }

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
    if (!drag) return;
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
    const target = clampScenePoint(point, scene.grid);
    if (drag.kind === 'token') {
      // Тянем токен за точку захвата, а не за левый верхний угол: иначе
      // токен «прыгает» под курсор при первом же движении.
      setPreviewScene(
        moveToken(drag.preview, drag.tokenId, {
          x: drag.tokenX + (target.x - drag.start.x),
          y: drag.tokenY + (target.y - drag.start.y),
        }),
      );
      return;
    }
    setPreviewScene(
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
      setDrag(null);
      return;
    }
    const next = previewScene;
    setDrag(null);
    setPreviewScene(null);
    if (next && next !== drag.preview && !sameSceneContent(drag.preview, next))
      onChange(next);
  };

  const rendered = previewScene ?? scene;
  const renderScene = useMemo(
    () => toRenderModelFromRecord(rendered, memberColors),
    [rendered, memberColors],
  );
  const selectedTokenIds = readOnly ? [] : tokenIdsOf(selection);

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      data-run-mode="true"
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
      onPointerCancel={finishDrag}
      onPointerLeave={(event) => {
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
